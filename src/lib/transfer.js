// Moving a project to another organization: who may, where to, and what the move will do.
// Pure (no Firebase), so the preview and its safety rules are unit-tested. The Firestore rules enforce
// the same limits (firestore.rules, "moving a project"; ADR-014).
import { isMyPersonalOrg, isPersonalOrgId, orgFullName, personalOrgId } from './model.js';

const ADMIN_ROLES = ['owner', 'admin'];

/** The reserved default Personal project ("personal-<uid>-tasks") stays in its workspace. */
export const isDefaultPersonalProject = (project) => typeof project?.id === 'string' && project.id.startsWith('personal-');

/**
 * Organizations this account may move the project into: ones it owns or administers, other than the
 * project's own, and its own Personal workspace (marked isNew when it hasn't been created yet). Never another account's Personal workspace. Empty when
 * the account isn't an owner/admin of the project's organization (a project manager alone can't move data
 * between organizations), or for the default Personal project.
 */
export function moveDestinations({ uid, orgs, project, orgRole }) {
  if (!project || isDefaultPersonalProject(project)) return [];
  if (!ADMIN_ROLES.includes(orgRole(project.orgId))) return [];
  const mine = personalOrgId(uid);
  const list = orgs.filter((o) => o.id !== project.orgId
    && ADMIN_ROLES.includes(orgRole(o.id))
    && (o.kind === 'org' || (isMyPersonalOrg(o, uid) && o.id === mine)));
  // Personal is always offered; when it doesn't exist yet it's created just before the move.
  if (project.orgId !== mine && !orgs.some((o) => o.id === mine)) {
    list.push({ id: mine, name: 'Personal', kind: 'personal', ownerId: uid, isNew: true });
  }
  return list;
}

export const canMoveProject = (args) => moveDestinations(args).length > 0;

const names = (list) => list.map((m) => m.name).sort((a, b) => a.localeCompare(b));

/**
 * What moving `project` from `from` to `to` will do, for the confirmation screen.
 * @param {object} p
 * @param {Array} p.fromMembers  directory cards of the source organization ({ uid, name })
 * @param {Array} p.toMembers    directory cards of the destination
 * @param {Array} p.roster       the project's members ({ uid, role })
 * @param {Array} p.tasks        the project's tasks ({ id, assigneeId })
 * @param {{ comments, history, invites }} p.counts  counted on the server
 * @param {Function} p.nameOf    uid -> display name
 */
export function movePlan({ project, from, to, fromMembers, toMembers, roster, tasks, counts, nameOf }) {
  const inTo = new Set(toMembers.map((m) => m.uid));
  const inFrom = new Set(fromMembers.map((m) => m.uid));
  const intoPersonal = to.kind === 'personal' || isPersonalOrgId(to.id);
  const membersOutside = roster.filter((m) => !inTo.has(m.uid)).map((m) => ({ ...m, name: nameOf(m.uid) }));
  const held = new Map();
  for (const t of tasks) {
    if (t.assigneeId && !inTo.has(t.assigneeId)) held.set(t.assigneeId, (held.get(t.assigneeId) || 0) + 1);
  }
  const assigneesOutside = [...held].map(([uid, count]) => ({ uid, name: nameOf(uid), count }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const tasksToUnassign = assigneesOutside.reduce((n, a) => n + a.count, 0);
  return {
    projectName: project.name,
    source: orgFullName(from),
    destination: orgFullName(to),
    intoPersonal,
    counts: {
      tasks: tasks.length,
      comments: counts.comments,
      history: counts.history,
      memberships: roster.length,
      invites: counts.invites,
    },
    // Organization-wide visibility: everyone in the destination will see it; source-only members won't.
    gain: names(toMembers.filter((m) => !inFrom.has(m.uid))),
    lose: names(fromMembers.filter((m) => !inTo.has(m.uid))),
    membersOutside,
    assigneesOutside,
    tasksToUnassign,
    needs: { removeMembers: membersOutside.length > 0, unassign: tasksToUnassign > 0 },
  };
}

/** Can the move go ahead with these choices? Every incompatible member and assignee needs an explicit yes. */
export function moveBlocked(plan, { removeMembers = false, unassign = false } = {}) {
  if (plan.needs.removeMembers && !removeMembers) return 'Confirm removing the project members who aren’t in the destination.';
  if (plan.needs.unassign && !unassign) return 'Confirm unassigning the tasks held by members who aren’t in the destination.';
  return '';
}

/** Splits writes into batches below Firestore's 500-write limit. */
export function chunk(list, size) {
  const out = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}
