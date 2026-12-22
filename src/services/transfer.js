// Moving a whole project to another organization (ADR-014). Runs in the app as the signed-in owner/admin,
// under the Firestore rules; no server or administrator credentials.
//
// 1. startMove: one transaction moves the project (orgId) and marks it (moveFrom, moveBy), and cancels the
//    project's pending invitations. From this moment the project, and new work on it, is in the destination.
// 2. finishMove: its project memberships, tasks, comments and history follow in batches. Anything created
//    in the source meanwhile is picked up by the next pass. When nothing is left, the marker is cleared.
// If the app closes half way, the marker stays and "Finish moving" (project page) runs step 2 again.
// Records not yet moved stay where they were: readable only by the source organization, as before.
import {
  collection, deleteField, doc, getCountFromServer, getDocs, query, runTransaction, serverTimestamp, where, writeBatch,
} from 'firebase/firestore';
import { chunk } from '../lib/transfer.js';
import { isPersonalOrgId } from '../lib/model.js';
import { requireOnline } from './common.js';

const inProject = (db, name, orgId, projectId) => query(collection(db, name), where('orgId', '==', orgId), where('projectId', '==', projectId));
const fail = (code, message) => Object.assign(new Error(message), { code });

async function pendingInvites(db, orgId, projectId) {
  const snap = await getDocs(query(collection(db, 'invites'), where('orgId', '==', orgId)));
  return snap.docs.filter((d) => d.data().projectId === projectId && d.data().status === 'pending');
}

async function countOf(db, q) {
  try {
    return (await getCountFromServer(q)).data().count;
  } catch {
    return (await getDocs(q)).size;
  }
}

/** Server-side counts for the confirmation screen: comments, history entries, pending invitations. */
export async function readMoveCounts(db, project) {
  requireOnline();
  const [comments, history, invites] = await Promise.all([
    countOf(db, inProject(db, 'comments', project.orgId, project.id)),
    countOf(db, inProject(db, 'activity', project.orgId, project.id)),
    pendingInvites(db, project.orgId, project.id).then((list) => list.length),
  ]);
  return { comments, history, invites };
}

/** Step 1. Refuses if the project isn't in `from` any more or another move is under way. */
export async function startMove(db, uid, { projectId, from, to }) {
  requireOnline();
  const invites = await pendingInvites(db, from, projectId);
  await runTransaction(db, async (tx) => {
    const ref = doc(db, 'projects', projectId);
    const snap = await tx.get(ref);
    if (!snap.exists() || snap.data().orgId !== from) throw fail('app/move-stale', 'This project has already moved or changed. Reload and try again.');
    if (snap.data().moveFrom) throw fail('app/move-in-progress', 'A move of this project is already under way.');
    tx.update(ref, { orgId: to, moveFrom: from, moveBy: uid, updatedAt: serverTimestamp() });
    // A pending invitation to this project must not end up granting anything in the destination.
    invites.forEach((d) => tx.update(d.ref, { status: 'revoked' }));
  });
}

/**
 * Commits writes in batches. A batch the rules refuse (for example a record that changed since it was
 * read, or a request over the rules' per-request lookup limit) is retried in halves; single writes that
 * are still refused are left for the next pass, which re-reads them.
 */
async function commitAll(db, ops, onDone, { batchSize, beforeStep }) {
  let refused = 0;
  const run = async (list) => {
    const batch = writeBatch(db);
    list.forEach((op) => op(batch));
    try {
      await batch.commit();
      onDone(list.length);
    } catch (e) {
      if (e.code !== 'permission-denied') throw e;
      if (list.length === 1) { refused += 1; return; }
      const half = Math.ceil(list.length / 2);
      await run(list.slice(0, half));
      await run(list.slice(half));
    }
  };
  for (const part of chunk(ops, batchSize)) {
    await beforeStep();
    await run(part);
  }
  return refused;
}

/**
 * Step 2, and the recovery for an interrupted move. unassign / removeMembers are the person's explicit
 * choices for assignees and project members who aren't in the destination; without them nothing that
 * would need them is written. onProgress({ done, total }).
 * batchSize and beforeStep(step) exist for tests: beforeStep runs before every commit (each batch, then
 * clearing the marker), and throwing from it stops the move there, like an app closed half way.
 */
export async function finishMove(db, uid, {
  projectId, from, to, unassign = false, removeMembers = false, onProgress = () => {}, batchSize = 200, beforeStep: hook = () => {},
}) {
  requireOnline();
  let done = 0;
  let step = 0;
  const beforeStep = async () => { await hook(step); step += 1; };
  for (let pass = 0; pass < 6; pass += 1) {
    const destIds = new Set((await getDocs(query(collection(db, 'orgMembers'), where('orgId', '==', to)))).docs.map((d) => d.data().uid));
    // Into a Personal workspace, only its owner comes along.
    const allowed = (memberUid) => destIds.has(memberUid) && (!isPersonalOrgId(to) || to === `personal-${memberUid}`);
    const [members, tasks, comments, history, invites] = await Promise.all([
      getDocs(inProject(db, 'projectMembers', from, projectId)),
      getDocs(inProject(db, 'tasks', from, projectId)),
      getDocs(inProject(db, 'comments', from, projectId)),
      getDocs(inProject(db, 'activity', from, projectId)),
      pendingInvites(db, from, projectId),
    ]);
    const ops = [];
    for (const d of members.docs) {
      if (allowed(d.data().uid)) ops.push((b) => b.update(d.ref, { orgId: to }));
      else if (removeMembers) ops.push((b) => b.delete(d.ref));
      else throw fail('app/move-needs-choice', 'Some project members aren’t in the destination. Choose to remove them to continue.');
    }
    for (const d of tasks.docs) {
      const { assigneeId } = d.data();
      if (!assigneeId || allowed(assigneeId)) ops.push((b) => b.update(d.ref, { orgId: to }));
      else if (unassign) ops.push((b) => b.update(d.ref, { orgId: to, assigneeId: null, assignedBy: null }));
      else throw fail('app/move-needs-choice', 'Some tasks are held by people who aren’t in the destination. Choose to unassign them to continue.');
    }
    for (const d of [...comments.docs, ...history.docs]) ops.push((b) => b.update(d.ref, { orgId: to }));
    for (const d of invites) ops.push((b) => b.update(d.ref, { status: 'revoked' }));
    if (!ops.length) {
      await beforeStep();
      const batch = writeBatch(db);
      batch.update(doc(db, 'projects', projectId), { moveFrom: deleteField(), moveBy: deleteField(), updatedAt: serverTimestamp() });
      await batch.commit();
      return { moved: done };
    }
    const total = done + ops.length;
    onProgress({ done, total });
    await commitAll(db, ops, (n) => { done += n; onProgress({ done, total }); }, { batchSize, beforeStep });
  }
  throw fail('app/move-incomplete', 'Some records could not be moved. The project is marked as still moving; try "Finish moving" again.');
}

/**
 * The whole move. Checks the explicit choices before writing anything, then runs both steps.
 * @param {{ projectId, from, to, plan, unassign, removeMembers, onProgress }} options
 */
export async function moveProject(db, uid, { projectId, from, to, plan, unassign = false, removeMembers = false, onProgress }) {
  if (plan?.needs.removeMembers && !removeMembers) throw fail('app/move-needs-choice', 'Confirm removing the project members who aren’t in the destination.');
  if (plan?.needs.unassign && !unassign) throw fail('app/move-needs-choice', 'Confirm unassigning the tasks held by people who aren’t in the destination.');
  await startMove(db, uid, { projectId, from, to });
  return finishMove(db, uid, { projectId, from, to, unassign, removeMembers, onProgress });
}
