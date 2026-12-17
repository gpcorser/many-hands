// The shape of Many Hands data, in one place. Pure JavaScript (no React, no Firebase), so the
// services, the migration script, the tests and future agents all share the same definitions.
// The Firestore rules (firestore.rules) are the enforcement; these mirror them.

// Stored keys stay short and stable. 'doing' predates this version, so it keeps its key and gets a plainer label.
export const TASK_STATUS = { todo: 'To do', doing: 'In progress', waiting: 'Waiting', done: 'Done' };
export const TASK_STATUS_KEYS = Object.keys(TASK_STATUS);
export const PRIORITY = { high: 'High', normal: 'Normal', low: 'Low' };
export const PRIORITY_RANK = { high: 0, normal: 1, low: 2 };

export const ORG_ROLE = { owner: 'Owner', admin: 'Administrator', member: 'Member' };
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
export const ORG_ID_PATTERN = /^[A-Za-z0-9-]{3,64}$/;

// Tasks written before projects existed have no priority; treat them as normal.
export const priorityOf = (task) => (PRIORITY[task?.priority] ? task.priority : 'normal');
export const isOpenStatus = (status) => status !== 'done';

export const normalizeEmail = (email = '') => String(email).trim().toLowerCase();
export const looksLikeEmail = (email) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email);
