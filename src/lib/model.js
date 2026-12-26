// The shape of Many Hands data, in one place. Pure JavaScript (no React, no Firebase), so the
// services, the migration script, the tests and future agents all share the same definitions.
// The Firestore rules (firestore.rules) are the enforcement; these mirror them.

// The statuses anyone can choose. Delegated is not a status: it is Waiting plus `delegatedTo`, the name of the
// person outside Many Hands who is doing the task (src/lib/categories.js).
export const TASK_STATUS = { todo: 'To Do', waiting: 'Waiting', done: 'Done' };
export const TASK_STATUS_KEYS = Object.keys(TASK_STATUS);
// What a stored task may hold (mirrors validTask() in firestore.rules). 'doing' (In progress) is a legacy value:
// no screen or tool offers it any more, and a task that still has it is shown as To Do.
export const STORED_TASK_STATUSES = ['todo', 'doing', 'waiting', 'done'];
/** The label for a stored status: legacy In progress reads as To Do. */
export const taskStatusLabel = (status) => TASK_STATUS[status] || (status === 'doing' ? TASK_STATUS.todo : '');
// The outside person's name for a delegated task: 1-80 characters, not blank. Mirrors validDelegation() in the rules.
export const DELEGATED_TO_MAX = 80;
export const PRIORITY = { high: 'High', normal: 'Normal', low: 'Low' };
export const PRIORITY_RANK = { high: 0, normal: 1, low: 2 };

// The three organization roles (ADR-018). Everyone in an organization is one of its members; "Members" is
// the list of them. 'member' is the legacy stored name of Viewer: read it as viewer, never write it.
export const ORG_ROLE = { owner: 'Owner', admin: 'Administrator', viewer: 'Viewer' };
export const ORG_ROLE_KEYS = Object.keys(ORG_ROLE);
/** A stored role as one of owner | admin | viewer ('member', the legacy name, is viewer). null for none. */
export const normalizeOrgRole = (role) => (role === 'member' ? 'viewer' : ORG_ROLE[role] ? role : role ? 'viewer' : null);
/** The label for a stored role: Owner, Administrator or Viewer. */
export const orgRoleLabel = (role) => ORG_ROLE[normalizeOrgRole(role)] || '';
// Legacy project roster roles. They are still stored, but grant nothing (ADR-018) and are not shown.
export const PROJECT_ROLE = { manager: 'Project manager', contributor: 'Contributor' };
export const PROJECT_STATUS = { active: 'Active', archived: 'Archived' };

export const INVITE_DAYS = 7; // the rules allow at most 14
export const TITLE_MAX = 120;
export const TEXT_MAX = 2000;
export const ACTIVITY_MAX = 500;

// Membership documents have predictable ids, so the rules can check them with exists().
export const orgMemberId = (orgId, uid) => `${orgId}_${uid}`;
export const projectMemberId = (projectId, uid) => `${projectId}_${uid}`;
export const personalOrgId = (uid) => `personal-${uid}`;
export const isPersonalOrgId = (orgId) => typeof orgId === 'string' && orgId.startsWith('personal-');
// The private Personal workspace is recognized by its data, never by its name: kind 'personal', owned by
// this account, at the id reserved for it. An ordinary organization called "Personal" is not one.
export const isMyPersonalOrg = (org, uid) => Boolean(org && uid && org.kind === 'personal' && org.ownerId === uid && org.id === personalOrgId(uid));
// Each Personal workspace has one default project, at a reserved id, where the global Add task puts
// tasks unless another project is chosen. A fixed id means two devices creating it at once can't make two.
export const personalTasksProjectId = (uid) => `${personalOrgId(uid)}-tasks`;
export const PERSONAL_TASKS_NAME = 'Personal tasks';
export const ORG_ID_PATTERN = /^[A-Za-z0-9-]{3,64}$/;

// Organization short label ("ALNO"): optional, one word of 1-10 letters or digits. A display value
// only, never an identifier, so two organizations may share one. Mirrors validShortLabel() in the rules.
export const SHORT_LABEL_MAX = 10;
export const SHORT_LABEL_PATTERN = /^[A-Za-z0-9]{1,10}$/;
export const SHORT_LABEL_HELP = 'Used in compact lists, for example ALNO or MLEHOA.';
// Projects may have one too, in the same format, shown in Tight display's Proj column instead of the name.
export const PROJECT_LABEL_HELP = 'Shown in Tight display instead of the full project name, for example SPRING. The full name stays everywhere else.';
/** '' means "no label". Returns an error message, or '' when the value is acceptable. */
export function shortLabelProblem(value) {
  const v = String(value ?? '').trim();
  if (!v) return '';
  if (/\s/.test(v)) return 'Use one word, with no spaces.';
  if (v.length > SHORT_LABEL_MAX) return `Use at most ${SHORT_LABEL_MAX} letters or digits.`;
  if (!SHORT_LABEL_PATTERN.test(v)) return 'Use only letters A-Z and digits 0-9.';
  return '';
}
/** The compact name for an organization: its short label, or its full name when it has none. */
export const orgCompactName = (org) => (org?.shortLabel || (org?.kind === 'personal' ? 'Personal' : org?.name) || '');
/** The full name for headings and details. */
export const orgFullName = (org) => (org?.kind === 'personal' ? 'Personal (only you)' : org?.name || '');

// Tasks written before projects existed have no priority; treat them as normal.
export const priorityOf = (task) => (PRIORITY[task?.priority] ? task.priority : 'normal');
export const isOpenStatus = (status) => status !== 'done';

export const normalizeEmail = (email = '') => String(email).trim().toLowerCase();
export const looksLikeEmail = (email) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email);
