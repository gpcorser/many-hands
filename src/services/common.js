// Shared helpers for the service layer. No React, and no app-wide Firebase instance:
// every service function takes the Firestore `db` it should use as its first argument.
import { collection, doc, onSnapshot } from 'firebase/firestore';

// Firestore queues writes while offline and their promises never settle, which would leave buttons
// spinning and let two people "take" the same task. Fail straight away instead.
export function requireOnline() {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw Object.assign(new Error('offline'), { code: 'app/offline' });
  }
}

export const rowsOf = (snap) => snap.docs.map((d) => ({ id: d.id, ...d.data() }));

// A fresh auto-id for a collection, without writing anything.
export const newId = (db, name) => doc(collection(db, name)).id;

// onSnapshot wrapper: calls onRows with plain { id, ...data } rows.
// confirmedOnly skips snapshots that still contain this device's unconfirmed writes. Membership lists use
// it: access must not be assumed (and other listeners started) until the server has accepted the change.
export function watch(q, onRows, onError = (e) => console.error(e), { confirmedOnly = false } = {}) {
  // includeMetadataChanges, so we also hear when a pending write is confirmed with no data change.
  return onSnapshot(q, { includeMetadataChanges: confirmedOnly }, (snap) => {
    if (confirmedOnly && snap.metadata.hasPendingWrites) return;
    onRows(rowsOf(snap));
  }, onError);
}

export function watchDoc(ref, onRow, onError = (e) => console.error(e)) {
  return onSnapshot(ref, (snap) => onRow(snap.exists() ? { id: snap.id, ...snap.data() } : null), onError);
}
