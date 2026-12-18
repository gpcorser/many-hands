// Migration from the single-community data model to organizations and projects.
//
//   community members  -> orgMembers in ONE organization you choose (with an owner you choose)
//   each issue         -> a project with the SAME id (issue owner = project manager)
//   each task          -> stays where it is, gains orgId + projectId (= its old issueId) and new defaults
//   each comment       -> stays where it is, gains orgId + projectId from its task
//
// Nothing is deleted. Legacy issues stay (unreadable under the new rules) so a rollback is possible.
// This file is pure apart from the `store` adapter it is handed, so it can run against the Admin SDK
// (scripts/migrate-to-orgs.mjs) or the emulator (tests/migration.test.js) unchanged.
//
// store = {
//   list(collection)            -> [{ id, data }]
//   get(path)                   -> data | null
//   commit(writes)              -> writes = [{ type: 'set' | 'update' | 'delete', path, data }]
//   serverTimestamp()           -> a server-timestamp sentinel for this SDK
//   deleteField()               -> a delete-this-field sentinel for this SDK (used by rollback)
// }
//
// Running while the OLD app is still live: task and comment writes only ADD fields the old app never
// writes, so nothing a person changes in the old app during the run is overwritten. Records the old app
// creates after the run are picked up by a catch-up run (--content-only) after the new rules are live.

export const MIGRATION_VERSION = 1;
const ID = /^[A-Za-z0-9-]{3,64}$/;
const PHONE = /^[(][0-9]{3}[)] [0-9]{3}-[0-9]{4}$/;
const PRIORITIES = ['low', 'normal', 'high'];
const STATUSES = ['todo', 'doing', 'waiting', 'done'];

export const orgMemberPath = (orgId, uid) => `orgMembers/${orgId}_${uid}`;
export const projectMemberPath = (projectId, uid) => `projectMembers/${projectId}_${uid}`;

export function checkOptions({ orgId, orgName, ownerUid, projectAccess = 'all' }) {
  const problems = [];
  if (!ID.test(orgId || '') || String(orgId).startsWith('personal-')) problems.push('--org-id must be 3-64 letters, digits or dashes (e.g. alano-club), and not start with "personal-".');
  if (!orgName || orgName.trim().length < 1 || orgName.trim().length > 80) problems.push('--org-name must be 1-80 characters.');
  if (!ownerUid) problems.push('--owner-uid is required (Firebase console > Authentication > Users > User UID).');
  if (!['all', 'owners'].includes(projectAccess)) problems.push('--project-access must be "all" or "owners".');
  return problems;
}

async function readSnapshot(store, orgId) {
  const rows = async (name) => (await store.list(name)).map(({ id, data }) => ({ id, ...data }));
  const [members, issues, tasks, comments, admins, bans] = await Promise.all(
    ['members', 'issues', 'tasks', 'comments', 'admins', 'bans'].map(rows),
  );
  return { members, issues, tasks, comments, admins, bans, org: await store.get(`orgs/${orgId}`) };
}

/**
 * Works out every write without making any. Safe to run against production.
 * Returns { writes, report } where report explains counts, skips and warnings in plain language.
 */
export async function planMigration(store, options) {
  const { orgId, orgName, ownerUid, projectAccess = 'all', adminsAsOrgAdmins = true, contentOnly = false } = options;
  const problems = checkOptions(options);
  if (problems.length) throw new Error(problems.join('\n'));

  const snap = await readSnapshot(store, orgId);
  const now = store.serverTimestamp();
  const writes = [];
  const report = { orgId, orgName, ownerUid, counts: {}, skipped: [], warnings: [], created: [] };
  const count = (k) => { report.counts[k] = (report.counts[k] || 0) + 1; };

  const banned = new Set(snap.bans.map((b) => b.id));
  const adminIds = new Set(snap.admins.map((a) => a.id));
  // Content-only (catch-up) runs never add people: anyone who signed up after the first run must be
  // invited properly, rather than being swept into the organization automatically.
  const alreadyIn = new Set((await store.list('orgMembers')).map(({ data }) => data).filter((m) => m.orgId === orgId).map((m) => m.uid));
  const people = snap.members.filter((m) => !banned.has(m.id) && (!contentOnly || alreadyIn.has(m.id)));
  if (contentOnly) {
    for (const m of snap.members) {
      if (!banned.has(m.id) && !alreadyIn.has(m.id)) report.skipped.push(`Member ${m.id} (${m.email || 'no email'}) is not in ${orgId} and was not added (content-only run). Invite them if they belong.`);
    }
  }
  const memberIds = new Set(people.map((m) => m.id));
  if (!memberIds.has(ownerUid)) {
    throw new Error(`The owner UID ${ownerUid} has no profile in members/. Pick the UID of an existing, non-removed member.`);
  }

  // 1. The organization.
  if (snap.org) {
    if (snap.org.ownerId !== ownerUid) throw new Error(`orgs/${orgId} already exists with a different owner. Choose another --org-id.`);
    report.skipped.push(`orgs/${orgId} already exists (re-run): left as is.`);
  } else {
    writes.push({ type: 'set', path: `orgs/${orgId}`, data: { name: orgName.trim(), kind: 'org', ownerId: ownerUid, createdAt: now } });
    report.created.push(`orgs/${orgId}`);
    count('orgs');
  }

  // 2. Org memberships, each carrying the person's directory card.
  for (const m of people) {
    const path = orgMemberPath(orgId, m.id);
    if (await store.get(path)) { report.skipped.push(`${path} already exists.`); continue; }
    const role = m.id === ownerUid ? 'owner' : adminsAsOrgAdmins && adminIds.has(m.id) ? 'admin' : 'member';
    const phone = PHONE.test(m.phone || '') ? m.phone : '';
    if (m.phone && !phone) report.warnings.push(`Member ${m.id}: phone "${m.phone}" isn't in (555) 123-4567 format, so it was left off their directory card.`);
    writes.push({
      type: 'set',
      path,
      data: {
        orgId, uid: m.id, role, name: String(m.name || 'Member').slice(0, 80), email: m.email || '', phone,
        addedBy: ownerUid, createdAt: now, viaInvite: null,
      },
    });
    report.created.push(path);
    count(`orgMembers (${role})`);
  }
  for (const b of snap.bans) report.skipped.push(`Removed member ${b.id} was not added to the organization.`);

  // 3. Issues become projects with the same id.
  const projectIds = new Set();
  const projectRosters = new Map(); // projectId -> uids given access in this run
  for (const issue of snap.issues) {
    if (!ID.test(issue.id)) { report.warnings.push(`Issue ${issue.id}: id can't be used as a project id; skipped with its tasks.`); continue; }
    projectIds.add(issue.id);
    const path = `projects/${issue.id}`;
    const existing = await store.get(path);
    if (existing) {
      if (existing.orgId !== orgId) throw new Error(`${path} already exists in another organization (${existing.orgId}).`);
      report.skipped.push(`${path} already exists.`);
    } else {
      const creator = memberIds.has(issue.ownerId) ? issue.ownerId : ownerUid;
      writes.push({
        type: 'set',
        path,
        data: {
          orgId,
          name: String(issue.title || 'Untitled').slice(0, 120),
          description: String(issue.description || '').slice(0, 2000),
          status: issue.status === 'resolved' ? 'archived' : 'active',
          dueDate: issue.dueDate || null,
          createdBy: creator,
          createdAt: issue.createdAt || now,
          updatedAt: now,
        },
      });
      report.created.push(path);
      count('projects');
    }
    // Project access. "all" keeps today's behaviour (everyone in the community sees every issue).
    const managers = new Set([ownerUid, issue.ownerId].filter((id) => memberIds.has(id)));
    const roster = projectAccess === 'all' ? people.map((p) => p.id) : [...managers];
    projectRosters.set(issue.id, new Set(roster));
    for (const uid of roster) {
      const pmPath = projectMemberPath(issue.id, uid);
      if (await store.get(pmPath)) continue;
      const role = managers.has(uid) ? 'manager' : 'contributor';
      writes.push({
        type: 'set',
        path: pmPath,
        data: { projectId: issue.id, orgId, uid, role, addedBy: ownerUid, createdAt: now, viaInvite: null },
      });
      report.created.push(pmPath);
      count(`projectMembers (${role})`);
    }
  }

  // 4. Tasks: same document, same id, same issueId; new fields added.
  const migratedTasks = new Map();
  const accessGaps = new Map();
  for (const t of snap.tasks) {
    if (t.orgId) {
      if (t.orgId === orgId) migratedTasks.set(t.id, t);
      else report.skipped.push(`tasks/${t.id} already belongs to org ${t.orgId}.`);
      continue;
    }
    if (!projectIds.has(t.issueId)) {
      report.skipped.push(`tasks/${t.id} points at missing issue "${t.issueId}"; it was never visible and stays hidden.`);
      count('tasks left hidden (no issue)');
      continue;
    }
    if (t.assigneeId && !memberIds.has(t.assigneeId)) {
      report.warnings.push(`tasks/${t.id} is assigned to ${t.assigneeId}, who is not a current member. A project manager can reassign it.`);
    } else if (t.assigneeId && projectAccess === 'owners' && !projectRosters.get(t.issueId)?.has(t.assigneeId)) {
      // With "owners" access an assignee who doesn't own the issue can no longer open their own task.
      const key = `${t.assigneeId}|${t.issueId}`;
      const gap = accessGaps.get(key) || { uid: t.assigneeId, projectId: t.issueId, open: 0, done: 0 };
      gap[t.status === 'done' ? 'done' : 'open'] += 1;
      accessGaps.set(key, gap);
    }
    if (!STATUSES.includes(t.status)) report.warnings.push(`tasks/${t.id} has unknown status "${t.status}"; it will need editing by a manager.`);
    // Only fields the old app never writes, so a concurrent edit in the old app can't be overwritten.
    // dueDate and followUpDate are optional in the new rules and are deliberately left untouched.
    const patch = {
      orgId,
      projectId: t.issueId,
      priority: PRIORITIES.includes(t.priority) ? t.priority : 'normal',
      assignedBy: t.assignedBy ?? null,
      updatedAt: t.updatedAt || t.createdAt || now,
    };
    writes.push({ type: 'update', path: `tasks/${t.id}`, data: patch });
    migratedTasks.set(t.id, { ...t, ...patch });
    count('tasks');
  }

  // 5. Comments follow their task.
  for (const c of snap.comments) {
    if (c.orgId) continue;
    const task = migratedTasks.get(c.taskId);
    if (!task) { report.skipped.push(`comments/${c.id} belongs to a task that isn't migrated; stays hidden.`); count('comments left hidden'); continue; }
    writes.push({ type: 'update', path: `comments/${c.id}`, data: { orgId, projectId: task.projectId } });
    count('comments');
  }

  report.accessGaps = [...accessGaps.values()];
  for (const g of report.accessGaps) {
    const name = snap.members.find((m) => m.id === g.uid)?.name || g.uid;
    const title = snap.issues.find((i) => i.id === g.projectId)?.title || g.projectId;
    report.warnings.push(`${name} (${g.uid}) is assigned ${g.open} open and ${g.done} done task(s) in "${title}" (${g.projectId}) but is not put on that project with --project-access owners. They can still see the tasks (every org member can), but can't update them until they're added to the project (Project > People).`);
  }

  report.legacy = { members: snap.members.length, issues: snap.issues.length, tasks: snap.tasks.length, comments: snap.comments.length, bans: snap.bans.length };
  return { writes, report, snapshot: snap };
}

const isNotFound = (e) => e?.code === 5 || e?.code === 'not-found' || /NOT_FOUND|No document to update/i.test(e?.message || '');

/**
 * Applies a plan in batches of at most 400 writes. If a batch fails (typically because someone deleted
 * a task in the old app mid-run), its writes are retried one at a time; updates to documents that no
 * longer exist are skipped and reported. Any other failure stops the run (re-running is safe).
 * Returns { applied, missing: [paths] }.
 */
export async function applyPlan(store, writes) {
  let applied = 0;
  const missing = [];
  for (let i = 0; i < writes.length; i += 400) {
    const chunk = writes.slice(i, i + 400);
    try {
      await store.commit(chunk);
      applied += chunk.length;
    } catch (batchError) {
      for (const w of chunk) {
        try {
          await store.commit([w]);
          applied += 1;
        } catch (e) {
          if (w.type === 'update' && isNotFound(e)) missing.push(w.path);
          else throw e;
        }
      }
    }
  }
  return { applied, missing };
}

/**
 * Checks the migrated organization is internally consistent. Returns a list of problems (empty = OK).
 */
export async function validateMigration(store, { orgId, ownerUid }) {
  const problems = [];
  const rows = async (name) => (await store.list(name)).map(({ id, data }) => ({ id, ...data }));
  const [issues, tasks, comments, projects, orgMembers, projectMembers, members, bans] = await Promise.all(
    ['issues', 'tasks', 'comments', 'projects', 'orgMembers', 'projectMembers', 'members', 'bans'].map(rows),
  );
  const org = await store.get(`orgs/${orgId}`);
  if (!org) problems.push(`orgs/${orgId} is missing.`);
  else if (org.ownerId !== ownerUid) problems.push(`orgs/${orgId} owner is ${org.ownerId}, expected ${ownerUid}.`);

  const inOrg = orgMembers.filter((m) => m.orgId === orgId);
  const orgUids = new Set(inOrg.map((m) => m.uid));
  if (!inOrg.some((m) => m.uid === ownerUid && m.role === 'owner')) problems.push('The owner has no owner membership.');
  // Members who signed up after the first run are intentionally NOT added by catch-up runs, so a
  // profile without a membership is not a problem here. (See the dry-run report for who they are.)
  void members; void bans;

  const projectById = new Map(projects.filter((p) => p.orgId === orgId).map((p) => [p.id, p]));
  for (const i of issues) if (!projectById.has(i.id)) problems.push(`Issue ${i.id} has no matching project.`);
  for (const p of projectById.values()) {
    const roster = projectMembers.filter((m) => m.projectId === p.id);
    if (!roster.some((m) => m.role === 'manager')) problems.push(`Project ${p.id} has no manager.`);
    for (const m of roster) {
      if (m.orgId !== orgId) problems.push(`${m.id}: orgId ${m.orgId} doesn't match the project.`);
      if (!orgUids.has(m.uid)) problems.push(`${m.id}: ${m.uid} is in the project but not the organization.`);
    }
  }
  const taskById = new Map(tasks.map((t) => [t.id, t]));
  for (const t of tasks) {
    if (t.orgId !== orgId) continue;
    if (!projectById.has(t.projectId)) problems.push(`tasks/${t.id} points at missing project ${t.projectId}.`);
    if (t.issueId && t.issueId !== t.projectId) problems.push(`tasks/${t.id}: projectId ${t.projectId} differs from issueId ${t.issueId}.`);
  }
  for (const c of comments) {
    if (c.orgId !== orgId) continue;
    const t = taskById.get(c.taskId);
    if (!t || t.projectId !== c.projectId || t.orgId !== c.orgId) problems.push(`comments/${c.id} doesn't match its task.`);
  }
  return problems;
}

// ---- backup / rollback ------------------------------------------------------------------------
// Backups are plain JSON. Timestamps become { "__timestamp": [seconds, nanoseconds] }.
export function toJSONSafe(value, isTimestamp) {
  if (value === null || typeof value !== 'object') return value;
  if (isTimestamp(value)) return { __timestamp: [value.seconds, value.nanoseconds] };
  if (Array.isArray(value)) return value.map((v) => toJSONSafe(v, isTimestamp));
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, toJSONSafe(v, isTimestamp)]));
}
export function fromJSONSafe(value, makeTimestamp) {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map((v) => fromJSONSafe(v, makeTimestamp));
  if (Array.isArray(value.__timestamp)) return makeTimestamp(...value.__timestamp);
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, fromJSONSafe(v, makeTimestamp)]));
}

/** Everything the migration reads or touches, as it was before. */
export async function takeBackup(store) {
  const out = { version: MIGRATION_VERSION, takenAt: new Date().toISOString(), collections: {} };
  for (const name of ['members', 'issues', 'tasks', 'comments', 'admins', 'bans', 'orgs', 'orgMembers', 'projects', 'projectMembers']) {
    out.collections[name] = await store.list(name);
  }
  return out;
}

const ADDED_TASK_FIELDS = ['orgId', 'projectId', 'priority', 'assignedBy', 'followUpDate', 'updatedAt'];
const ADDED_COMMENT_FIELDS = ['orgId', 'projectId'];

/**
 * Plans a rollback of one migration run.
 *
 * mode 'undo' (default): removes only what the migration added (and new-app fields the old app would
 * reject), so edits people made to titles, status, assignees or comments after the migration are kept.
 *   - legacy tasks: the added fields are deleted; status 'waiting' (new) becomes 'doing'
 *   - comments on those tasks: orgId/projectId deleted
 *   - documents the run created (report.created) are deleted
 * mode 'exact': puts every backed-up task and comment back exactly as it was (later edits are lost),
 *   then deletes the created documents.
 * Documents created in the new app after the migration are never deleted; they are counted in `notes`.
 * Returns { writes, notes }.
 */
export async function planRollback(store, backup, report, { mode = 'undo' } = {}) {
  const writes = [];
  const notes = [];
  const del = store.deleteField();
  const backedUp = (name) => new Map((backup.collections[name] || []).map(({ id, data }) => [id, data]));
  const oldTasks = backedUp('tasks');
  const oldComments = backedUp('comments');

  if (mode === 'exact') {
    for (const [id, data] of oldTasks) writes.push({ type: 'set', path: `tasks/${id}`, data });
    for (const [id, data] of oldComments) writes.push({ type: 'set', path: `comments/${id}`, data });
  } else {
    const legacyTaskIds = new Set([...oldTasks].filter(([, d]) => !d.orgId).map(([id]) => id));
    let newerTasks = 0;
    for (const { id, data } of await store.list('tasks')) {
      if (!legacyTaskIds.has(id)) {
        if (data.orgId === report.orgId) newerTasks += 1;
        continue;
      }
      const original = oldTasks.get(id);
      const patch = {};
      for (const f of ADDED_TASK_FIELDS) if (f in data && !(f in original)) patch[f] = del;
      if (data.status === 'waiting') patch.status = 'doing';
      if (Object.keys(patch).length) writes.push({ type: 'update', path: `tasks/${id}`, data: patch });
    }
    for (const { id, data } of await store.list('comments')) {
      if (!legacyTaskIds.has(data.taskId)) continue;
      const original = oldComments.get(id) || {};
      const patch = {};
      for (const f of ADDED_COMMENT_FIELDS) if (f in data && !(f in original)) patch[f] = del;
      if (Object.keys(patch).length) writes.push({ type: 'update', path: `comments/${id}`, data: patch });
    }
    if (newerTasks) notes.push(`${newerTasks} task(s) created in the new app after the migration were left in place. The old app won't show them.`);
  }

  const existedBefore = new Set(
    ['orgs', 'orgMembers', 'projects', 'projectMembers'].flatMap((n) => (backup.collections[n] || []).map(({ id }) => `${n}/${id}`)),
  );
  for (const path of report.created) if (!existedBefore.has(path)) writes.push({ type: 'delete', path });
  notes.push('Activity entries, invitations, and organizations/projects/memberships created in the new app are not deleted; the old rules make them unreadable.');
  return { writes, notes };
}
