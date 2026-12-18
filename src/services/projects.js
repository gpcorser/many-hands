// Projects and project membership.
import { collection, doc, query, serverTimestamp, where, writeBatch } from 'firebase/firestore';
import { projectMemberId } from '../lib/model.js';
import { newId, requireOnline, watch, watchDoc } from './common.js';

/** Starts a project in an organization. The creator becomes its manager. Returns the project id. */
export async function createProject(db, uid, orgId, { name, description = '', dueDate = null }) {
  requireOnline();
  const projectId = newId(db, 'projects');
  const batch = writeBatch(db);
  batch.set(doc(db, 'projects', projectId), {
    orgId,
    name: name.trim(),
    description: description.trim(),
    status: 'active',
    dueDate: dueDate || null,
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

export async function updateProject(db, projectId, patch) {
  requireOnline();
  const batch = writeBatch(db);
  batch.update(doc(db, 'projects', projectId), { ...patch, updatedAt: serverTimestamp() });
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
