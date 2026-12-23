// Unsaved changes on screens that stay open while the navigation is usable (task details, Edit profile).
// A form marks itself dirty; the navigation, Back buttons and Close ask before leaving it.
// Pure apart from window.confirm, so the bookkeeping is unit-tested.
const dirty = new Set();

export function setDirty(key, isDirty) {
  if (isDirty) dirty.add(key);
  else dirty.delete(key);
}

export const hasDirty = () => dirty.size > 0;

export const DISCARD_QUESTION = 'Discard your unsaved changes?';

/** True when it's fine to leave: nothing unsaved, or the person agreed to discard it. */
export function confirmLeave(ask = (q) => globalThis.confirm?.(q) ?? true) {
  if (!dirty.size) return true;
  if (!ask(DISCARD_QUESTION)) return false;
  dirty.clear();
  return true;
}
