// Where the global Add task may put a task. Pure, so the safety rules are unit-tested:
// - it starts in the signed-in account's own Personal workspace and its default project, every time;
// - Personal is recognized by kind, owner and reserved id, never by its name;
// - other organizations are offered only where the account holds a place on an active project;
// - a project is only ever accepted together with the organization it belongs to.
import { PERSONAL_TASKS_NAME, isMyPersonalOrg, personalOrgId, personalTasksProjectId } from './model.js';

/**
 * Where a new task can go, for the global Add task: the private Personal workspace first (always offered,
 * even before it exists), then every organization where I hold a place on at least one active project.
 * Projects I can only see aren't offered: adding a task needs a place on the project (the rules agree).
 */
export function addTaskTargets({ uid, orgs, myProjects }) {
  const personalId = personalOrgId(uid);
  const personal = orgs.find((o) => o.id === personalId);
  const defaultId = personalTasksProjectId(uid);
  const active = myProjects.filter((p) => p.status !== 'archived');
  const personalProjects = personal && isMyPersonalOrg(personal, uid) ? active.filter((p) => p.orgId === personalId) : [];
  const targets = [{
    org: personal || { id: personalId, kind: 'personal', ownerId: uid, name: 'Personal' },
    personal: true,
    // The default project leads, listed even before it exists (it's created on save).
    projects: [
      personalProjects.find((p) => p.id === defaultId) || { id: defaultId, orgId: personalId, name: PERSONAL_TASKS_NAME, missing: true },
      ...personalProjects.filter((p) => p.id !== defaultId),
    ],
  }];
  for (const org of orgs) {
    if (org.kind !== 'org') continue;
    const projects = active.filter((p) => p.orgId === org.id);
    if (projects.length) targets.push({ org, personal: false, projects });
  }
  return targets;
}

/** The project to preselect when an organization is chosen: Personal's default, or the only one; otherwise none. */
export function projectForOrg(target) {
  if (!target) return '';
  if (target.personal) return target.projects[0].id;
  return target.projects.length === 1 ? target.projects[0].id : '';
}


/**
 * Why the current choice can't be saved, or '' when it can. Guards against a project left over from
 * the previously chosen organization.
 */
export function targetProblem(targets, orgId, projectId) {
  const target = targets.find((t) => t.org.id === orgId);
  if (!target) return 'Choose an organization.';
  const project = target.projects.find((p) => p.id === projectId);
  if (!project || project.orgId !== orgId) return 'Choose a project in this organization.';
  return '';
}
