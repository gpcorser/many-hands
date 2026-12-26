// The Edit task form: what it starts with, and what Save writes. Pure JavaScript (no React, no Firebase), so
// the behavior is unit-tested and the service (src/services/tasks.js saveTask) stays thin.
//
// Save writes only the fields the person changed in the form, compared with what the form started with, so
// a change someone else saved meanwhile to another field is never overwritten. Nothing is written before Save.
import { categoryOf, delegatedToOf, patchForCategory } from './categories.js';
import { PRIORITY } from './model.js';
import { stateChangeText } from './status.js';

/** The form's starting values for a task. category is one of To Do | Waiting | Delegated | Done. */
export function taskFormValues(task) {
  return {
    title: task.title || '',
    description: task.description || '',
    category: categoryOf(task),
    delegatedTo: delegatedToOf(task),
    assigneeId: task.assigneeId || '',
    dueDate: task.dueDate || '',
    followUpDate: task.followUpDate || '',
    priority: PRIORITY[task.priority] ? task.priority : 'normal',
  };
}

/** What stops Save, shown beside the field: { field: message }. Empty when the form can be saved. */
export function taskFormProblems(form) {
  const problems = {};
  if (!form.title.trim()) problems.title = 'Enter a title.';
  if (form.category === 'delegated' && !form.delegatedTo.trim()) problems.delegatedTo = 'Enter who is doing it.';
  return problems;
}

const CONTENT = ['title', 'description', 'priority', 'dueDate', 'followUpDate'];
const stored = (field, value) => {
  if (field === 'title' || field === 'description') return value.trim();
  if (field === 'dueDate' || field === 'followUpDate') return value || null;
  return value;
};

/**
 * The write for Save: { patch, entries } where entries are history lines ({ type, text }) for the same batch.
 * patch is {} when nothing changed. nameOf(uid) names a new assignee for the history.
 */
export function taskSavePlan(task, initial, form, { uid, nameOf = () => 'someone' } = {}) {
  const patch = {};
  const entries = [];

  const edited = CONTENT.filter((f) => stored(f, form[f]) !== stored(f, initial[f]));
  edited.forEach((f) => { patch[f] = stored(f, form[f]); });
  if (edited.length) entries.push({ type: 'edited', text: 'Edited the details' });

  const name = form.delegatedTo.trim();
  const categoryChanged = form.category !== initial.category;
  const nameChanged = form.category === 'delegated' && name !== initial.delegatedTo.trim();
  if (categoryChanged || nameChanged) {
    const change = patchForCategory(task, form.category, { delegatedTo: name });
    if (change) {
      Object.assign(patch, change);
      const before = { status: task.status, delegatedTo: delegatedToOf(task) || null };
      const after = { status: change.status, delegatedTo: 'delegatedTo' in change ? change.delegatedTo : before.delegatedTo };
      entries.push({ type: 'status', text: stateChangeText(before, after) });
    }
  }

  if ((form.assigneeId || '') !== (initial.assigneeId || '')) {
    const next = form.assigneeId || null;
    patch.assigneeId = next;
    patch.assignedBy = next ? uid : null;
    entries.push({ type: 'assigned', text: next ? `Assigned to ${nameOf(next)}` : 'Unassigned' });
  }
  return { patch, entries };
}
