// "Tight display": a flat, one-row-per-item view of Today, My tasks, Projects and People.
// Independent of light/dark. Saved per signed-in account on this device under its own key, so one
// account never reads another's choice. The key doesn't start with "mh-", so logging out keeps it: it is
// a display preference, not personal data (see ADR-016).
export const displayKey = (uid) => `many-hands-display:${uid}`;

export function loadTight(uid, storage = globalThis.localStorage) {
  if (!uid) return false;
  try {
    return storage?.getItem(displayKey(uid)) === 'tight';
  } catch {
    return false;
  }
}

export function saveTight(uid, tight, storage = globalThis.localStorage) {
  if (!uid) return;
  try {
    if (tight) storage?.setItem(displayKey(uid), 'tight');
    else storage?.removeItem(displayKey(uid));
  } catch {
    // Storage can be blocked; the choice still holds for this visit.
  }
}
