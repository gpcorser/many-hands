// Actions that sit on a row, beside what they act on, so nobody has to pick the parent again:
//   organization row  orange "+ Project" (a project in that organization) and Edit
//   project row       "+ Task" (a task in that project) and Edit
//   task row          Edit and Delete
// plus the blue "+ Organization" at the top of Today, My Tasks and All Tasks. Each shows only to people
// allowed to use it (src/lib/permissions.js, the rules agree). Each is its own button, so using it never
// toggles the row or opens it. Nothing is created until the form is submitted; nothing is deleted until
// the confirmation's Delete button.
import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { db } from '../firebase.js';
import { useData } from '../lib/data.jsx';
import { orgFullName } from '../lib/model.js';
import { canCreateProject, canCreateTask, canDeleteTask, canEditOrg, canEditTask, canManageProject } from '../lib/permissions.js';
import { deleteTask } from '../services/tasks.js';
import { AddTaskForm } from './AddTask.jsx';
import { NewOrgForm, NewProjectForm } from './CreateForms.jsx';
import { ConfirmDialog, Icons, Modal } from './ui.jsx';

// Edit screens open over the current screen, so Save and Cancel come straight back to it as it was.
function useOver() {
  const location = useLocation();
  return { backgroundLocation: location.state?.backgroundLocation || location };
}

const taskPath = (task) => `/task/${task.id}`;
export const editProjectPath = (projectId) => `/projects/${projectId}/edit`;
export const editOrgPath = (orgId) => `/orgs/${orgId}/edit`;

function Announce({ text }) {
  return <span className="sr-live sr-only" role="status" aria-live="polite">{text}</span>;
}

/** Delete task, confirmed first. Says what actually happens to its comments and history. */
export function DeleteTaskDialog({ task, onCancel, onDeleted }) {
  const { orgById } = useData();
  const org = orgById.get(task.orgId);
  return (
    <ConfirmDialog title="Delete task?" confirmLabel="Delete task" onCancel={onCancel} onDone={onDeleted || onCancel}
      onConfirm={() => deleteTask(db, task.id)}>
      <p>The task <strong>“{task.title}”</strong> will be deleted for everyone in <span className="ent-org">{orgFullName(org)}</span>.</p>
      <p>Its comments and history stay in the records but are no longer shown anywhere. This can’t be undone.</p>
    </ConfirmDialog>
  );
}

/** Edit and Delete on a task row. Edit opens the task's edit form. */
export function TaskRowActions({ task }) {
  const { can } = useData();
  const over = useOver();
  const [deleting, setDeleting] = useState(false);
  if (!canEditTask(can, task)) return null;
  return (
    <span className="row-actions">
      <Link to={taskPath(task)} state={over} className="row-act" aria-label={`Edit task “${task.title}”`}><Icons.edit /></Link>
      {canDeleteTask(can, task) && (
        <button type="button" className="row-act row-act-danger" aria-label={`Delete task “${task.title}”`} onClick={() => setDeleting(true)}><Icons.trash /></button>
      )}
      {deleting && <DeleteTaskDialog task={task} onCancel={() => setDeleting(false)} />}
    </span>
  );
}

/** "+ Task" for one project: the Add task form with that project already chosen. */
export function AddTaskHere({ project, label = 'Task' }) {
  const { can } = useData();
  const [open, setOpen] = useState(false);
  const [added, setAdded] = useState('');
  if (!canCreateTask(can, project)) return null;
  return (
    <>
      <button type="button" className="create-btn create-task" aria-label={`Add task to ${project.name}`} onClick={() => { setAdded(''); setOpen(true); }}>
        <Icons.plus width="16" height="16" /><span>{label}</span>
      </button>
      <Announce text={added && `Added “${added}”.`} />
      {open && <AddTaskForm projectId={project.id} onClose={() => setOpen(false)} onAdded={setAdded} />}
    </>
  );
}

/** "+ Project" for one organization: the Add project form with that organization already chosen. */
export function AddProjectHere({ org }) {
  const { can } = useData();
  const [open, setOpen] = useState(false);
  const [added, setAdded] = useState('');
  if (!canCreateProject(can, org)) return null;
  return (
    <>
      <button type="button" className="create-btn create-project" aria-label={`Add project to ${orgFullName(org)}`} onClick={() => { setAdded(''); setOpen(true); }}>
        <Icons.plus width="16" height="16" /><span>Project</span>
      </button>
      <Announce text={added && `Added “${added}”.`} />
      {open && (
        <Modal title="Add project" onClose={() => setOpen(false)}>
          <NewProjectForm orgs={[org]} defaultOrgId={org.id} onCancel={() => setOpen(false)}
            onCreated={(name) => { setAdded(name); setOpen(false); }} />
        </Modal>
      )}
    </>
  );
}

/** The actions on an organization row: + Project, then Edit. */
export function OrgRowActions({ org }) {
  const { can } = useData();
  const over = useOver();
  return (
    <span className="row-actions">
      <AddProjectHere org={org} />
      {canEditOrg(can, org) && (
        <Link to={editOrgPath(org.id)} state={over} className="row-act" aria-label={`Edit organization ${org.name}`}><Icons.edit /></Link>
      )}
    </span>
  );
}

/** The actions on a project row: + Task, then Edit. */
export function ProjectRowActions({ project }) {
  const { can } = useData();
  const over = useOver();
  return (
    <span className="row-actions">
      <AddTaskHere project={project} />
      {canManageProject(can, project) && (
        <Link to={editProjectPath(project.id)} state={over} className="row-act" aria-label={`Edit project ${project.name}`}><Icons.edit /></Link>
      )}
    </span>
  );
}

/** The blue "+ Organization" at the top of the task screens. Anyone may start an organization. */
export function AddOrgButton() {
  const [open, setOpen] = useState(false);
  const [added, setAdded] = useState('');
  const close = () => setOpen(false);
  return (
    <>
      <button type="button" className="create-btn create-org" aria-label="Add organization" onClick={() => { setAdded(''); setOpen(true); }}>
        <Icons.plus width="16" height="16" /><span>Organization</span>
      </button>
      <Announce text={added && 'Organization added.'} />
      {open && (
        <Modal title="Add organization" onClose={close}>
          <NewOrgForm onDone={() => { setAdded('yes'); close(); }} onCancel={close} />
        </Modal>
      )}
    </>
  );
}
