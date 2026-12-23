// Projects and project membership.
import { collection, deleteField, doc, getDocFromServer, query, serverTimestamp, where, writeBatch } from 'firebase/firestore';
import { PERSONAL_TASKS_NAME, personalOrgId, personalTasksProjectId, projectMemberId } from '../lib/model.js';
import { createPersonalWorkspace } from './orgs.js';
import { newId, requireOnline, watch, watchDoc } from './common.js';

/**
 * Starts a project in an organization. The creator becomes its manager. Returns the project id.
 * shortLabel is optional (one word, 1-10 letters or digits); leave it empty to store none.
 */
export async function createProject(db, uid, orgId, { name, description = '', dueDate = null, shortLabel = '', projectId = newId(db, 'projects') }) {
  requireOnline();
  const label = String(shortLabel || '').trim();
  const batch = writeBatch(db);
  batch.set(doc(db, 'projects', projectId), {
    orgId,
    name: name.trim(),
    description: description.trim(),
    status: 'active',
    dueDate: dueDate || null,
    ...(label ? { shortLabel: label } : {}),
    createdBy: uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'projectMembers', projectMemberId(projectId, uid)), {
    projectId, orgId, uid, role: 'manager', addedBy: uid, createdAt: serverTimestamp(), viaInvite: null,
  });
  await batch.commit();
  return projectId;
}

/** A patch with shortLabel '' removes the label (older projects simply have none). */
export async function updateProject(db, projectId, patch) {
  requireOnline();
  const clean = { ...patch };
  if ('shortLabel' in clean) {
    const label = String(clean.shortLabel || '').trim();
    clean.shortLabel = label || deleteField();
  }
  const batch = writeBatch(db);
  batch.update(doc(db, 'projects', projectId), { ...clean, updatedAt: serverTimestamp() });
  await batch.commit();
}

/** Adds someone who is already in the organization. */
export async function addProjectMember(db, addedBy, { projectId, orgId, uid, role = 'contributor' }) {
  requireOnline();
  const batch = writeBatch(db);
  batch.set(doc(db, 'projectMembers', projectMemberId(projectId, uid)), {
    projectId, orgId, uid, role, addedBy, createdAt: serverTimestamp(), viaInvite: null,
  });
  await batch.commit();
}

export async function setProjectRole(db, projectId, uid, role) {
  requireOnline();
  const batch = writeBatch(db);
  batch.update(doc(db, 'projectMembers', projectMemberId(projectId, uid)), { role });
  await batch.commit();
}

export async function removeProjectMember(db, projectId, uid) {
  requireOnline();
  const batch = writeBatch(db);
  batch.delete(doc(db, 'projectMembers', projectMemberId(projectId, uid)));
  await batch.commit();
}

export const myProjectMembershipsQuery = (db, uid) => query(collection(db, 'projectMembers'), where('uid', '==', uid));
// Both filters are needed: the rules check membership through orgId *and* projectId.
export const projectRosterQuery = (db, orgId, projectId) => query(
  collection(db, 'projectMembers'), where('orgId', '==', orgId), where('projectId', '==', projectId),
);
// Every project in an organization. Any current member of the org may run it.
export const orgProjectsQuery = (db, orgId) => query(collection(db, 'projects'), where('orgId', '==', orgId));
// Every project membership in an organization: who works on which project. Any org member may run it.
export const orgProjectMembersQuery = (db, orgId) => query(collection(db, 'projectMembers'), where('orgId', '==', orgId));

export const watchMyProjectMemberships = (db, uid, onRows, onError) => watch(myProjectMembershipsQuery(db, uid), onRows, onError, { confirmedOnly: true });
export const watchProjectRoster = (db, orgId, projectId, onRows, onError) => watch(projectRosterQuery(db, orgId, projectId), onRows, onError);
export const watchOrgProjects = (db, orgId, onRows, onError) => watch(orgProjectsQuery(db, orgId), onRows, onError);
export const watchOrgProjectMembers = (db, orgId, onRows, onError) => watch(orgProjectMembersQuery(db, orgId), onRows, onError);
export const watchProject = (db, projectId, onRow, onError) => watchDoc(doc(db, 'projects', projectId), onRow, onError);

// Did a create fail only because another device (or tab) created the same record first? Reads go to
// the server: a cached "missing" answer would hide the other device's write.
async function existsOnServer(ref) {
  try {
    return (await getDocFromServer(ref)).exists();
  } catch {
    return false; // Unreadable means it isn't ours to use.
  }
}

/**
 * Makes sure the signed-in account has its private Personal workspace and that workspace's default
 * project, creating whichever is missing through the normal create flow. Safe to run on two devices at
 * once: both records have fixed ids, the rules refuse a second create, and the loser checks the
 * winner's record exists instead of making another. Never touches any shared organization.
 * @param {{ org: boolean, project: boolean }} have what the data layer already shows
 * @returns {Promise<{ orgId: string, projectId: string }>}
 */
export async function ensurePersonalTasks(db, uid, card, have = { org: false, project: false }) {
  requireOnline();
  const orgId = personalOrgId(uid);
  const projectId = personalTasksProjectId(uid);
  if (!have.org) {
    try {
      await createPersonalWorkspace(db, uid, card);
    } catch (e) {
      if (!(await existsOnServer(doc(db, 'orgs', orgId)))) throw e;
    }
  }
  if (!have.project) {
    try {
      await createProject(db, uid, orgId, { name: PERSONAL_TASKS_NAME, projectId });
    } catch (e) {
      if (!(await existsOnServer(doc(db, 'projects', projectId)))) throw e;
    }
  }
  return { orgId, projectId };
}
