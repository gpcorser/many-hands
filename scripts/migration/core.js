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
// }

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
  const { orgId, orgName, ownerUid, projectAccess = 'all', adminsAsOrgAdmins = true } = options;
  const problems = checkOptions(options);
  if (problems.length) throw new Error(problems.join('\n'));

  const snap = await readSnapshot(store, orgId);
  const now = store.serverTimestamp();
  const writes = [];
  const report = { orgId, orgName, ownerUid, counts: {}, skipped: [], warnings: [], created: [] };
  const count = (k) => { report.counts[k] = (report.counts[k] || 0) + 1; };

  const banned = new Set(snap.bans.map((b) => b.id));
  const adminIds = new Set(snap.admins.map((a) => a.id));
  const people = snap.members.filter((m) => !banned.has(m.id));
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
    }
    if (!STATUSES.includes(t.status)) report.warnings.push(`tasks/${t.id} has unknown status "${t.status}"; it will need editing by a manager.`);
    const patch = {
      orgId,
      projectId: t.issueId,
      priority: PRIORITIES.includes(t.priority) ? t.priority : 'normal',
      assignedBy: t.assignedBy ?? null,
      dueDate: t.dueDate ?? null,
      followUpDate: t.followUpDate ?? null,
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

  report.legacy = { members: snap.members.length, issues: snap.issues.length, tasks: snap.tasks.length, comments: snap.comments.length, bans: snap.bans.length };
  return { writes, report, snapshot: snap };
}

/** Applies a plan in batches of at most 400 writes. */
export async function applyPlan(store, writes) {
  for (let i = 0; i < writes.length; i += 400) await store.commit(writes.slice(i, i + 400));
  return writes.length;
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
  const banned = new Set(bans.map((b) => b.id));
  for (const m of members) if (!banned.has(m.id) && !orgUids.has(m.id)) problems.push(`Member ${m.id} has no membership in ${orgId}.`);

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

/**
 * Puts tasks and comments back exactly as backed up, and deletes the documents the migration created
 * (listed in its report). Documents created later by people using the new app are reported, not deleted.
 */
export function planRollback(backup, report) {
  const writes = [];
  for (const name of ['tasks', 'comments']) {
    for (const { id, data } of backup.collections[name] || []) writes.push({ type: 'set', path: `${name}/${id}`, data });
  }
  const existedBefore = new Set(
    ['orgs', 'orgMembers', 'projects', 'projectMembers'].flatMap((n) => (backup.collections[n] || []).map(({ id }) => `${n}/${id}`)),
  );
  for (const path of report.created) if (!existedBefore.has(path)) writes.push({ type: 'delete', path });
  return writes;
}
