// Builds the starting organization the way a person does it in the app (the clean-initialization
// release path, see docs/migration.md): through the app's own services, so every write is checked by
// the real security rules. Used by the emulator preview seed and by tests/starting-org.test.js.
//
//   owner   creates the org and two projects, invites the admin (org admin) and a member (one project only)
//   admin   accepts the invite; the owner then makes them manager of both projects
//   member  accepts the invite: works on "Spring cleanup" only, but (like every org member) can SEE
//           both projects and their tasks
//
// dbFor(uid) must return a Firestore instance signed in as that person, with a verified email.
// people = { owner, admin, member }, each { uid, card: { name, email, phone } }.
import { createOrganization, createPersonalWorkspace, updateOrganization } from '../src/services/orgs.js';
import { addProjectMember, createProject } from '../src/services/projects.js';
import { acceptInvite, createInvite } from '../src/services/invites.js';
import { createTask } from '../src/services/tasks.js';

const day = (n) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  // Local calendar date (toISOString is UTC, which is already tomorrow on a US evening).
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export async function buildStartingOrg(dbFor, { owner, admin, member }, { orgName = 'George Corser', shortLabel = '' } = {}) {
  const o = dbFor(owner.uid);
  const orgId = await createOrganization(o, owner.uid, owner.card, orgName, { shortLabel });
  const org = { id: orgId, name: orgName };
  const cleanup = await createProject(o, owner.uid, orgId, { name: 'Spring cleanup', description: 'Test project: everyone on it can see these tasks.', dueDate: day(30) });
  const newsletter = await createProject(o, owner.uid, orgId, { name: 'Newsletter', description: 'Test project: run by the administrators. Everyone in the organization can see it.' });

  // Invitations are bound to the email, as in the app. Only the owner may invite an administrator.
  const inviter = { uid: owner.uid, name: owner.card.name };
  const inviteAdmin = { orgId, orgRole: 'admin', projectId: null, projectRole: null, invitedBy: owner.uid };
  inviteAdmin.id = await createInvite(o, inviter, { org, email: admin.card.email, orgRole: 'admin' });
  const inviteMember = { orgId, orgRole: 'member', projectId: cleanup, projectRole: 'contributor', invitedBy: owner.uid };
  inviteMember.id = await createInvite(o, inviter, { org, project: { id: cleanup, name: 'Spring cleanup' }, email: member.card.email });
  await acceptInvite(dbFor(admin.uid), admin.uid, admin.card, inviteAdmin);
  await acceptInvite(dbFor(member.uid), member.uid, member.card, inviteMember);

  // Both administrators manage both test projects.
  for (const projectId of [cleanup, newsletter]) {
    await addProjectMember(o, owner.uid, { projectId, orgId, uid: admin.uid, role: 'manager' });
  }

  const a = dbFor(admin.uid);
  const tasks = {
    bags: await createTask(o, owner.uid, { orgId, projectId: cleanup, title: 'Buy trash bags and gloves', assigneeId: member.uid, dueDate: day(0), priority: 'high' }),
    dumpster: await createTask(o, owner.uid, { orgId, projectId: cleanup, title: 'Reserve the dumpster', dueDate: day(5) }),
    route: await createTask(a, admin.uid, { orgId, projectId: cleanup, title: 'Map the pickup route', assigneeId: admin.uid, dueDate: day(-1), status: 'doing' }),
    draft: await createTask(a, admin.uid, { orgId, projectId: newsletter, title: 'Draft the March issue', assigneeId: admin.uid, dueDate: day(3) }),
    photos: await createTask(a, admin.uid, { orgId, projectId: newsletter, title: 'Collect photos', assigneeId: owner.uid, followUpDate: day(0) }),
  };
  return { orgId, projects: { cleanup, newsletter }, tasks };
}

/**
 * Illustrative sample data for the preview (not used on the live app): organizations with short labels,
 * one the owner is NOT in (to show isolation between organizations), and a private personal list.
 *   Alano Club (ALNO)                                   owner; Sam is a member
 *   Meadow Lake Estates Homeowners Association (MLEHOA) the admin's own org; the owner is not in it
 *   Personal (GCP)                                      the owner's private list
 */
export async function buildSampleOrgs(dbFor, { owner, admin, member }) {
  const o = dbFor(owner.uid);
  const a = dbFor(admin.uid);
  const alano = await createOrganization(o, owner.uid, owner.card, 'Alano Club', { shortLabel: 'ALNO' });
  const meeting = await createProject(o, owner.uid, alano, { name: 'Monthly meeting' });
  await createProject(o, owner.uid, alano, { name: 'Fundraiser', description: 'No tasks yet: still listed so it can be found.' });
  await createTask(o, owner.uid, { orgId: alano, projectId: meeting, title: 'Book the hall', assigneeId: owner.uid, dueDate: day(7) });
  await createTask(o, owner.uid, { orgId: alano, projectId: meeting, title: 'Order coffee and snacks' });
  const inviteSam = { orgId: alano, orgRole: 'member', projectId: null, projectRole: null, invitedBy: owner.uid };
  inviteSam.id = await createInvite(o, { uid: owner.uid, name: owner.card.name }, { org: { id: alano, name: 'Alano Club' }, email: member.card.email });
  await acceptInvite(dbFor(member.uid), member.uid, member.card, inviteSam);

  const hoa = await createOrganization(a, admin.uid, admin.card, 'Meadow Lake Estates Homeowners Association', { shortLabel: 'MLEHOA' });
  const pool = await createProject(a, admin.uid, hoa, { name: 'Pool opening' });
  await createTask(a, admin.uid, { orgId: hoa, projectId: pool, title: 'Hire a lifeguard', assigneeId: admin.uid, dueDate: day(10) });

  const personal = await createPersonalWorkspace(o, owner.uid, owner.card);
  await updateOrganization(o, personal, { name: 'Personal', shortLabel: 'GCP' });
  const list = await createProject(o, owner.uid, personal, { name: 'My list' });
  await createTask(o, owner.uid, { orgId: personal, projectId: list, title: 'Renew library card', assigneeId: owner.uid });
  return { alano, hoa, personal };
}
