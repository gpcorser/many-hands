// Builds the starting organization the way a person does it in the app (the clean-initialization
// release path, see docs/migration.md): through the app's own services, so every write is checked by
// the real security rules. Used by the emulator preview seed and by tests/starting-org.test.js.
//
//   owner   creates the org and two projects, invites the admin (org admin) and a member (one project only)
//   admin   accepts the invite; the owner then makes them manager of both projects
//   member  accepts the invite and only ever sees "Spring cleanup"
//
// dbFor(uid) must return a Firestore instance signed in as that person, with a verified email.
// people = { owner, admin, member }, each { uid, card: { name, email, phone } }.
import { createOrganization } from '../src/services/orgs.js';
import { addProjectMember, createProject } from '../src/services/projects.js';
import { acceptInvite, createInvite } from '../src/services/invites.js';
import { createTask } from '../src/services/tasks.js';

const day = (n) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return d.toISOString().slice(0, 10);
};

export async function buildStartingOrg(dbFor, { owner, admin, member }, { orgName = 'George Corser' } = {}) {
  const o = dbFor(owner.uid);
  const orgId = await createOrganization(o, owner.uid, owner.card, orgName);
  const org = { id: orgId, name: orgName };
  const cleanup = await createProject(o, owner.uid, orgId, { name: 'Spring cleanup', description: 'Test project: everyone on it can see these tasks.', dueDate: day(30) });
  const newsletter = await createProject(o, owner.uid, orgId, { name: 'Newsletter', description: 'Test project: administrators only.' });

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
