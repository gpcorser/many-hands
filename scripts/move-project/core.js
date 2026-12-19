// Moves ONE project, with everything that depends on it, from one organization to another.
// An administrative operation run with the Admin SDK (scripts/move-project.mjs), never from the app:
// the client rules deliberately make orgId unchangeable on projects, tasks, comments and activity,
// and this tool doesn't change that.
//
// What a move does, all in ONE Firestore transaction (all or nothing):
//   projects/{id}               orgId -> destination (same id, same history)
//   tasks, comments, activity   orgId -> destination (same ids); nothing else changes, except tasks
//                               whose assignee isn't in the destination, if you chose "unassign"
//   projectMembers              orgId -> destination for people in the destination organization;
//                               people who aren't: kept (inert until invited) or removed, as you choose
//   invites (pending, for it)   revoked, if you chose so (they would grant access in the wrong org)
//   activity (new)              one "Moved from A to B" entry per task
// Nobody is invited or added to the destination organization.
//
// Inside the transaction every document read for the plan is read again and compared. If anything
// changed since the dry run (someone edited a task, posted a comment ...), nothing is written and you
// re-run the dry run. Documents CREATED in the source organization between the plan and the commit
// aren't covered by that check, so validateMove() looks for them afterwards and a follow-up run moves
// them (planMove is idempotent: what's already in the destination is left alone).
//
// store = {
//   get(path)                      -> data | null
//   where(collection, field, value) -> [{ id, data }]
//   list(collection)               -> [{ id, data }]
//   newId(collection)              -> a fresh document id
//   transaction(fn)                -> runs fn(tx) atomically; tx.get(path) -> data | null,
//                                     tx.set(path, data), tx.update(path, data), tx.delete(path)
//   serverTimestamp()              -> a server-timestamp sentinel for this SDK
//   isTimestamp(value)             -> true for this SDK's Timestamp
// }

export const MOVE_VERSION = 1;
export const MAX_WRITES = 450; // a transaction allows 500; leave room

const CHILDREN = ['tasks', 'comments', 'activity'];

const norm = (s) => String(s ?? '').trim().toLowerCase().replace(/\s+/g, ' ');

/** A stable fingerprint of a document's data, for "has it changed since the plan?". */
export function fingerprint(data, isTimestamp) {
  const walk = (v) => {
    if (v === null || typeof v !== 'object') return v;
    if (isTimestamp(v)) return { __ts: [v.seconds, v.nanoseconds] };
    if (Array.isArray(v)) return v.map(walk);
    return Object.fromEntries(Object.keys(v).sort().map((k) => [k, walk(v[k])]));
  };
  return data == null ? 'MISSING' : JSON.stringify(walk(data));
}

// ---------------------------------------------------------------- read-only inventory
/**
 * Read only. Projects whose name contains `projectText` (case-insensitive), with their organization,
 * and organizations whose name or short label matches any of `orgNames` exactly (case-insensitive).
 * Says plainly whether each organization is an app personal workspace (kind "personal", id
 * "personal-<uid>") or an ordinary organization that merely has "Personal" in its name.
 */
export async function inventory(store, { projectText = '', orgNames = [] } = {}) {
  const [projects, orgs, orgMembers] = await Promise.all([store.list('projects'), store.list('orgs'), store.list('orgMembers')]);
  const orgById = new Map(orgs.map(({ id, data }) => [id, data]));
  const memberCount = (orgId) => orgMembers.filter(({ data }) => data.orgId === orgId).length;
  const describeOrg = (id) => {
    const o = orgById.get(id);
    if (!o) return { id, missing: true };
    const personalWorkspace = o.kind === 'personal' && id.startsWith('personal-');
    return {
      id,
      name: o.name,
      shortLabel: o.shortLabel || null,
      kind: o.kind,
      ownerId: o.ownerId,
      members: memberCount(id),
      type: personalWorkspace ? 'APP PERSONAL WORKSPACE (private, owner only)' : o.kind === 'org' ? 'ordinary organization' : `unexpected kind "${o.kind}"`,
    };
  };
  const wanted = norm(projectText);
  const matchedProjects = projects
    .filter(({ data }) => wanted && norm(data.name).includes(wanted))
    .map(({ id, data }) => ({ id, name: data.name, status: data.status, org: describeOrg(data.orgId) }));
  const matchedOrgs = Object.fromEntries(orgNames.map((name) => [name, orgs
    .filter(({ data }) => norm(data.name) === norm(name) || norm(data.shortLabel) === norm(name))
    .map(({ id }) => describeOrg(id))]));
  const notes = [];
  if (wanted && matchedProjects.length !== 1) notes.push(`${matchedProjects.length} projects match "${projectText}". Choose one by id; nothing is guessed.`);
  for (const [name, list] of Object.entries(matchedOrgs)) {
    if (list.length !== 1) notes.push(`${list.length} organizations are named "${name}". Choose one by id; nothing is guessed.`);
  }
  return { projects: matchedProjects, orgs: matchedOrgs, notes };
}

// ---------------------------------------------------------------- plan
/**
 * Works out a move without writing anything. Safe against production.
 *
 * options:
 *   projectId, destOrgId          ids (never names), chosen from inventory()
 *   actorUid                      recorded on the "Moved" history entries (default: destination owner)
 *   rosterOutside                 'keep' | 'remove'   project members who aren't in the destination org
 *   assigneesOutside              'keep' | 'unassign' tasks assigned to people not in the destination org
 *   pendingInvites                'revoke'            pending invitations to this project
 * Each of the last three is only required when that situation exists; the report lists it under
 * `decisions` otherwise, and the plan is not ready.
 */
export async function planMove(store, options) {
  const { projectId, destOrgId, rosterOutside = null, assigneesOutside = null, pendingInvites = null } = options;
  const problems = [];
  const decisions = [];
  const warnings = [];
  const fail = (message) => ({ ready: false, writes: [], snapshot: [], report: { problems: [message], decisions, warnings } });

  if (!projectId || !destOrgId) return fail('Both a project id and a destination organization id are required.');
  const project = await store.get(`projects/${projectId}`);
  if (!project) return fail(`No project has the id ${projectId}.`);
  const dest = await store.get(`orgs/${destOrgId}`);
  if (!dest) return fail(`No organization has the id ${destOrgId}.`);
  if (dest.kind !== 'org') return fail(`${destOrgId} is a personal workspace. Projects can only be moved into an ordinary organization.`);

  // Children are found by projectId, in ANY organization, so a half-finished earlier run is picked up.
  const children = {};
  for (const name of CHILDREN) children[name] = await store.where(name, 'projectId', projectId);
  const roster = await store.where('projectMembers', 'projectId', projectId);
  const invites = (await store.where('invites', 'projectId', projectId)).filter(({ data }) => data.status === 'pending');

  // The source is the project's organization, unless an earlier run already moved the project itself.
  const childOrgIds = new Set([...CHILDREN.flatMap((n) => children[n]), ...roster].map(({ data }) => data.orgId));
  childOrgIds.delete(destOrgId);
  let sourceOrgId = project.orgId;
  if (sourceOrgId === destOrgId) {
    if (childOrgIds.size === 0) {
      return { ready: true, alreadyDone: true, writes: [], snapshot: [], report: { problems, decisions, warnings, nothingToDo: true } };
    }
    if (childOrgIds.size > 1) return fail(`Records of this project are spread over several organizations (${[...childOrgIds].join(', ')}). Fix by hand.`);
    [sourceOrgId] = childOrgIds;
  } else if ([...childOrgIds].some((id) => id !== sourceOrgId)) {
    return fail(`Some records of this project belong to an organization other than ${sourceOrgId} or ${destOrgId}: ${[...childOrgIds].filter((id) => id !== sourceOrgId).join(', ')}. Fix by hand.`);
  }
  const source = await store.get(`orgs/${sourceOrgId}`);
  if (!source) warnings.push(`The source organization ${sourceOrgId} no longer exists.`);

  const destMembers = await store.where('orgMembers', 'orgId', destOrgId);
  const sourceMembers = await store.where('orgMembers', 'orgId', sourceOrgId);
  const inDest = new Set(destMembers.map(({ data }) => data.uid));
  const inSource = new Set(sourceMembers.map(({ data }) => data.uid));
  const cardName = new Map([...sourceMembers, ...destMembers].map(({ data }) => [data.uid, data.name]));
  const who = (uid) => ({ uid, name: cardName.get(uid) || '(no directory card)' });

  const actorUid = options.actorUid || dest.ownerId;
  if (!inDest.has(actorUid)) problems.push(`The actor ${actorUid} is not a member of the destination organization.`);

  // ---- people
  const rosterIn = roster.filter(({ data }) => inDest.has(data.uid));
  const rosterOut = roster.filter(({ data }) => !inDest.has(data.uid));
  if (rosterOut.length && !['keep', 'remove'].includes(rosterOutside)) {
    decisions.push(`${rosterOut.length} project member(s) are not in the destination organization: ${rosterOut.map(({ data }) => `${who(data.uid).name} (${data.role})`).join(', ')}. `
      + 'Choose rosterOutside "keep" (their place stays but gives no access unless they are later invited to the destination) or "remove" (backed up, restorable). Nobody is invited automatically.');
  }
  if (!rosterIn.some(({ data }) => data.role === 'manager')) {
    warnings.push('No project manager will be a member of the destination organization. Its owners/admins can still manage the project.');
  }

  const tasks = children.tasks;
  const outsideAssigned = tasks.filter(({ data }) => data.assigneeId && !inDest.has(data.assigneeId));
  if (outsideAssigned.length && !['keep', 'unassign'].includes(assigneesOutside)) {
    decisions.push(`${outsideAssigned.length} task(s) are assigned to people not in the destination organization: `
      + `${outsideAssigned.map(({ id, data }) => `"${data.title}" (${id}) → ${who(data.assigneeId).name}`).join('; ')}. `
      + 'Choose assigneesOutside "keep" (shown as "someone no longer in this project" until reassigned) or "unassign" (restorable).');
  }
  if (invites.length && pendingInvites !== 'revoke') {
    decisions.push(`${invites.length} pending invitation(s) to this project would grant access through ${sourceOrgId}. Choose pendingInvites "revoke"; re-invite from the destination afterwards if needed.`);
  }

  // ---- visibility (reading follows organization membership)
  const gain = [...inDest].filter((u) => !inSource.has(u)).map(who);
  const lose = [...inSource].filter((u) => !inDest.has(u)).map(who);

  // ---- writes
  const now = store.serverTimestamp();
  const writes = [];
  const snapshot = [];
  const touch = (path, data) => snapshot.push({ path, data });
  const moveRecord = { projectId, sourceOrgId, destOrgId, unassigned: [], removedMembers: [], revokedInvites: [], addedActivity: [] };

  touch(`projects/${projectId}`, project);
  if (project.orgId !== destOrgId) writes.push({ type: 'update', path: `projects/${projectId}`, data: { orgId: destOrgId, updatedAt: now } });

  for (const name of CHILDREN) {
    for (const { id, data } of children[name]) {
      if (data.orgId === destOrgId) continue;
      touch(`${name}/${id}`, data);
      const patch = { orgId: destOrgId };
      if (name === 'tasks') {
        patch.updatedAt = now; // also makes any pending status Undo refuse, as it should
        if (data.assigneeId && !inDest.has(data.assigneeId) && assigneesOutside === 'unassign') {
          Object.assign(patch, { assigneeId: null, assignedBy: null });
          moveRecord.unassigned.push({ taskId: id, assigneeId: data.assigneeId, assignedBy: data.assignedBy ?? null });
        }
      }
      writes.push({ type: 'update', path: `${name}/${id}`, data: patch });
    }
  }
  for (const { id, data } of roster) {
    if (data.orgId === destOrgId) continue;
    touch(`projectMembers/${id}`, data);
    if (!inDest.has(data.uid) && rosterOutside === 'remove') {
      writes.push({ type: 'delete', path: `projectMembers/${id}` });
      moveRecord.removedMembers.push({ id, data });
    } else {
      writes.push({ type: 'update', path: `projectMembers/${id}`, data: { orgId: destOrgId } });
    }
  }
  if (pendingInvites === 'revoke') {
    for (const { id, data } of invites) {
      touch(`invites/${id}`, data);
      writes.push({ type: 'update', path: `invites/${id}`, data: { status: 'revoked' } });
      moveRecord.revokedInvites.push(id);
    }
  }
  const fromName = source?.name || sourceOrgId;
  for (const { id, data } of tasks) {
    if (data.orgId === destOrgId) continue;
    const activityId = store.newId('activity');
    moveRecord.addedActivity.push(activityId);
    writes.push({
      type: 'set',
      path: `activity/${activityId}`,
      data: {
        taskId: id, projectId, orgId: destOrgId, actorId: actorUid, type: 'edited',
        text: `Moved from ${fromName} to ${dest.name}`.slice(0, 500), createdAt: now,
      },
    });
  }

  if (writes.length > MAX_WRITES) problems.push(`${writes.length} writes is more than one transaction can hold (${MAX_WRITES}). This tool only does atomic moves.`);

  const count = (n) => children[n].filter(({ data }) => data.orgId !== destOrgId).length;
  const report = {
    project: { id: projectId, name: project.name, status: project.status },
    source: { id: sourceOrgId, name: source?.name ?? null, kind: source?.kind ?? null },
    destination: { id: destOrgId, name: dest.name, kind: dest.kind, shortLabel: dest.shortLabel || null },
    actor: who(actorUid),
    counts: {
      tasks: count('tasks'), comments: count('comments'), activity: count('activity'),
      projectMembers: roster.filter(({ data }) => data.orgId !== destOrgId).length,
      pendingInvites: invites.length, newHistoryEntries: moveRecord.addedActivity.length, totalWrites: writes.length,
    },
    roster: {
      staying: rosterIn.map(({ data }) => ({ ...who(data.uid), role: data.role })),
      notInDestination: rosterOut.map(({ data }) => ({ ...who(data.uid), role: data.role })),
    },
    assigneesNotInDestination: outsideAssigned.map(({ id, data }) => ({ taskId: id, title: data.title, ...who(data.assigneeId) })),
    pendingInvites: invites.map(({ id, data }) => ({ id, email: data.email })),
    visibility: {
      gain, lose,
      summary: `${gain.length} member(s) of ${dest.name} who aren't in ${fromName} will be able to SEE this project. `
        + `${lose.length} member(s) of ${fromName} who aren't in ${dest.name} will LOSE sight of it.`,
    },
    problems, decisions, warnings,
  };
  return { ready: !problems.length && !decisions.length, writes, snapshot, moveRecord, report };
}

// ---------------------------------------------------------------- apply
/**
 * Applies a ready plan in one transaction. Every document the plan read is read again; if any has
 * changed (or appeared/disappeared), nothing is written and an app/move-conflict error lists them.
 */
export async function applyMove(store, plan) {
  if (!plan.ready) throw new Error('This plan is not ready: see report.problems and report.decisions.');
  if (!plan.writes.length) return { applied: 0 };
  await store.transaction(async (tx) => {
    const changed = [];
    for (const { path, data } of plan.snapshot) {
      const now = await tx.get(path);
      if (fingerprint(now, store.isTimestamp) !== fingerprint(data, store.isTimestamp)) changed.push(path);
    }
    if (changed.length) {
      throw Object.assign(new Error(`Changed since the dry run, nothing was written: ${changed.join(', ')}. Run the dry run again.`), { code: 'app/move-conflict', changed });
    }
    for (const w of plan.writes) {
      if (w.type === 'set') tx.set(w.path, w.data);
      else if (w.type === 'update') tx.update(w.path, w.data);
      else tx.delete(w.path);
    }
  });
  return { applied: plan.writes.length };
}

// ---------------------------------------------------------------- validate
/** Checks every record of the project is in the destination. Returns problems (empty = consistent). */
export async function validateMove(store, { projectId, destOrgId }) {
  const problems = [];
  const project = await store.get(`projects/${projectId}`);
  if (!project) return [`Project ${projectId} is missing.`];
  if (project.orgId !== destOrgId) problems.push(`projects/${projectId} is in ${project.orgId}, not ${destOrgId}.`);
  for (const name of [...CHILDREN, 'projectMembers']) {
    for (const { id, data } of await store.where(name, 'projectId', projectId)) {
      if (data.orgId !== destOrgId) problems.push(`${name}/${id} is still in ${data.orgId} (probably created during the move: run the move again to bring it across).`);
    }
  }
  for (const { id, data } of await store.where('invites', 'projectId', projectId)) {
    if (data.status === 'pending' && data.orgId !== destOrgId) problems.push(`invites/${id} is a pending invitation through ${data.orgId}.`);
  }
  return problems;
}

// ---------------------------------------------------------------- undo
/**
 * Plans moving the project back, from the move record saved at apply time. Field by field, so edits
 * made after the move (titles, status, comments) are kept:
 *   every record of the project currently in the destination goes back to the source (including
 *   ones created after the move); removed project members are restored if they don't exist again;
 *   tasks unassigned by the move get their assignee back if still unassigned; invitations the move
 *   revoked become pending again if still revoked; the "Moved" history entries are deleted.
 */
export async function planUndo(store, moveRecord) {
  const { projectId, sourceOrgId, destOrgId } = moveRecord;
  const writes = [];
  const notes = [];
  const project = await store.get(`projects/${projectId}`);
  if (!project) return { writes, notes: [`Project ${projectId} no longer exists; nothing to undo.`] };
  const added = new Set(moveRecord.addedActivity);
  if (project.orgId === destOrgId) writes.push({ type: 'update', path: `projects/${projectId}`, data: { orgId: sourceOrgId, updatedAt: store.serverTimestamp() } });
  for (const name of [...CHILDREN, 'projectMembers']) {
    for (const { id, data } of await store.where(name, 'projectId', projectId)) {
      if (name === 'activity' && added.has(id)) continue;
      if (data.orgId !== destOrgId) continue;
      const patch = { orgId: sourceOrgId };
      if (name === 'tasks') patch.updatedAt = store.serverTimestamp();
      writes.push({ type: 'update', path: `${name}/${id}`, data: patch });
    }
  }
  for (const id of added) {
    if (await store.get(`activity/${id}`)) writes.push({ type: 'delete', path: `activity/${id}` });
  }
  for (const { id, data } of moveRecord.removedMembers) {
    if (await store.get(`projectMembers/${id}`)) notes.push(`projectMembers/${id} exists again; left as it is.`);
    else writes.push({ type: 'set', path: `projectMembers/${id}`, data: { ...data, orgId: sourceOrgId } });
  }
  for (const { taskId, assigneeId, assignedBy } of moveRecord.unassigned) {
    const task = await store.get(`tasks/${taskId}`);
    if (!task) notes.push(`Task ${taskId} was deleted; its assignee isn't restored.`);
    else if (task.assigneeId) notes.push(`Task ${taskId} has been assigned since; left as it is.`);
    else {
      const w = writes.find((x) => x.path === `tasks/${taskId}`);
      if (w) Object.assign(w.data, { assigneeId, assignedBy });
      else writes.push({ type: 'update', path: `tasks/${taskId}`, data: { assigneeId, assignedBy, updatedAt: store.serverTimestamp() } });
    }
  }
  for (const id of moveRecord.revokedInvites) {
    const invite = await store.get(`invites/${id}`);
    if (invite?.status === 'revoked') writes.push({ type: 'update', path: `invites/${id}`, data: { status: 'pending' } });
    else if (invite) notes.push(`Invitation ${id} is now "${invite.status}"; left as it is.`);
  }
  if (writes.length > MAX_WRITES) notes.push(`${writes.length} writes: more than one transaction; the undo is applied in parts.`);
  return { writes, notes };
}

/** Applies undo writes (one transaction when they fit). */
export async function applyWrites(store, writes) {
  for (let i = 0; i < writes.length; i += MAX_WRITES) {
    const chunk = writes.slice(i, i + MAX_WRITES);
    await store.transaction(async (tx) => {
      for (const w of chunk) {
        if (w.type === 'set') tx.set(w.path, w.data);
        else if (w.type === 'update') tx.update(w.path, w.data);
        else tx.delete(w.path);
      }
    });
  }
  return { applied: writes.length };
}
