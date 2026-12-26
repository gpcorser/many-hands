// What the assistant may do, decided before anything runs (pure: no Firebase, so it is unit-tested).
// The actions themselves run in src/assistant/tools.js, through the service layer in src/services/tasks.js.
// It acts as the signed-in member, so the Firestore rules still decide in the end. The checks here mirror
// those rules so the assistant can refuse up front, say why, and offer something the member can do instead.
// It only ever sees tasks the member can already read.
import { TASK_STATUS } from '../lib/model.js';
import { TASK_CATEGORIES, categoryOf } from '../lib/categories.js';
import { stateLabel } from '../lib/status.js';
import { canClaim, canComment, canEditTask } from '../lib/permissions.js';

export { TASK_STATUS };
export const READ_TOOLS = new Set(['find_tasks']);
export const WRITE_TOOLS = new Set(['take_task', 'set_my_task_status', 'add_comment']);
const COMMENT_MAX = 2000;
const FIND_LIMIT = 15;

export function parseArgs(raw) {
  try {
    const value = JSON.parse(raw || '{}');
    return value && typeof value === 'object' && !Array.isArray(value) ? value : null;
  } catch {
    return null;
  }
}

// ctx: { uid, tasks, projects, nameOf, can }
const findTask = (ctx, id) => (typeof id === 'string' ? ctx.tasks.find((t) => t.id === id) : undefined);
const projectOf = (ctx, task) => ctx.projects.find((p) => p.id === task.projectId);
const holderName = (ctx, task) => (task.assigneeId === ctx.uid ? 'you' : task.assigneeId ? ctx.nameOf(task.assigneeId) : 'no one');
export const taskPath = (task) => `/task/${task.id}`;

const commentInstead = (title, who) => ({
  label: `Leave ${who} a comment instead`,
  draft: `Comment on “${title}”: `,
});

// Read-only search over the data the app already loaded (the same live listeners every screen uses).
export function findTasks(args, ctx) {
  const query = typeof args?.query === 'string' ? args.query.trim().toLowerCase() : '';
  const scope = ['needs_someone', 'mine', 'all'].includes(args?.scope) ? args.scope : 'all';
  // Filter by the menu's categories (To Do, Waiting, Delegated, Done); legacy In progress counts as To Do.
  const status = Object.hasOwn(TASK_CATEGORIES, args?.status ?? '') ? args.status : null;
  const rows = [];
  for (const task of ctx.tasks) {
    const project = projectOf(ctx, task);
    if (!project) continue;
    if (scope === 'needs_someone' && (task.assigneeId || task.status === 'done')) continue;
    if (scope === 'mine' && task.assigneeId !== ctx.uid) continue;
    if (status && categoryOf(task) !== status) continue;
    const text = `${task.title} ${task.description || ''} ${project.name}`.toLowerCase();
    if (query && !text.includes(query)) continue;
    rows.push({
      task_id: task.id,
      title: task.title,
      project: project.name,
      status: stateLabel(task, { outside: false }),
      held_by: holderName(ctx, task),
    });
  }
  return { count: rows.length, tasks: rows.slice(0, FIND_LIMIT) };
}

// Turns a proposed action into a card: { status: 'pending', ... } or { status: 'refused', reason, alternative }.
export function planAction(name, rawArgs, ctx) {
  const args = parseArgs(rawArgs);
  const refuse = (reason, alternative = null) => ({ status: 'refused', reason, alternative });
  if (!args) return refuse("I couldn't read that request. Try asking again in different words.");

  const task = findTask(ctx, args.task_id);
  if (!task) return refuse("I can't find that task. It may have been deleted.");
  if (!projectOf(ctx, task)) return refuse("That task's project isn't available to you.");
  const base = { taskId: task.id, projectId: task.projectId, orgId: task.orgId, title: task.title };
  const holder = task.assigneeId ? ctx.nameOf(task.assigneeId) : null;
  // Everyone in the organization can read and comment on the task. Changing it needs an owner or
  // administrator role in its organization (ADR-018), the same check as the rules.
  const viewerRefusal = () => refuse(
    `You can see “${task.title}” and comment on it, but only the organization's owners and administrators can change it.`,
    commentInstead(task.title, 'them'),
  );

  if (name === 'take_task') {
    if (!canEditTask(ctx.can, task)) return viewerRefusal();
    if (task.assigneeId === ctx.uid) return refuse(`“${task.title}” is already yours.`);
    if (task.assigneeId || !canClaim(ctx.can, task)) {
      return refuse(
        `${holder} is already responsible for “${task.title}”. Open the task to change who is responsible.`,
        commentInstead(task.title, holder.split(' ')[0]),
      );
    }
    return {
      ...base,
      status: 'pending',
      kind: 'take',
      summary: `Take “${task.title}”?`,
      detail: "You'll be responsible for it. Owners and administrators can change that.",
    };
  }

  if (name === 'set_my_task_status') {
    const next = args.status;
    // To Do, Waiting or Done. Delegating to someone outside Many Hands needs their name, so it's done in the task's details.
    if (!Object.hasOwn(TASK_STATUS, next ?? '')) return refuse('I can set a task to To Do, Waiting or Done. To delegate it to someone outside Many Hands, open the task and choose Delegated.');
    if (!canEditTask(ctx.can, task)) return viewerRefusal();
    if (categoryOf(task) === next) return refuse(`“${task.title}” is already ${TASK_STATUS[next]}.`);
    return {
      ...base,
      status: 'pending',
      kind: 'status',
      next,
      summary: `Mark “${task.title}” as ${TASK_STATUS[next]}?`,
      detail: `It's ${stateLabel(task, { outside: false })} now.`,
    };
  }

  if (name === 'add_comment') {
    if (!canComment(ctx.can, task)) return refuse("You can't comment on that task.");
    const text = typeof args.text === 'string' ? args.text.trim() : '';
    if (!text) return refuse('A comment needs some text.');
    if (text.length > COMMENT_MAX) return refuse(`Comments can be up to ${COMMENT_MAX} characters.`);
    return {
      ...base,
      status: 'pending',
      kind: 'comment',
      text,
      summary: `Comment on “${task.title}”?`,
      detail: text,
    };
  }

  return refuse("That's not something I can do. You can do it from the task or issue screen.");
}

