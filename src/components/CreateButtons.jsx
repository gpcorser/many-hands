// The three creation buttons on Today, My tasks and All Tasks: Add task (the app's action color), Add project
// (orange, like project names) and Add organization (blue, like organization names). Each opens the existing
// form in a dialog; nothing is created until that form is submitted, and the same permission checks apply
// (the rules are the real enforcement). Projects can be added to any organization the person is in.
import { useState } from 'react';
import { useData } from '../lib/data.jsx';
import { AddTaskForm } from './AddTask.jsx';
import { NewOrgForm, NewProjectForm } from './CreateForms.jsx';
import { Icons, Modal } from './ui.jsx';

export default function CreateButtons({ forMe = false }) {
  const { orgs, currentOrg } = useData();
  const [open, setOpen] = useState(null); // 'task' | 'project' | 'org' | null
  const [added, setAdded] = useState('');
  const close = () => setOpen(null);
  return (
    <div className="create-tools" role="group" aria-label="Create">
      <button type="button" className="create-btn create-task" aria-label="Add task" onClick={() => { setAdded(''); setOpen('task'); }}>
        <Icons.plus width="18" height="18" /><span>Task</span>
      </button>
      <button type="button" className="create-btn create-project" aria-label="Add project" onClick={() => setOpen('project')}>
        <Icons.plus width="18" height="18" /><span>Project</span>
      </button>
      <button type="button" className="create-btn create-org" aria-label="Add organization" onClick={() => setOpen('org')}>
        <Icons.plus width="18" height="18" /><span>Organization</span>
      </button>
      <p className="sr-live" role="status" aria-live="polite">{added && `Added “${added}”.`}</p>
      {open === 'task' && <AddTaskForm forMe={forMe} onClose={close} onAdded={setAdded} />}
      {open === 'project' && (
        <Modal title="Add project" onClose={close}>
          {orgs.length ? (
            <NewProjectForm orgs={orgs} defaultOrgId={currentOrg?.id} onCancel={close} />
          ) : (
            <p className="muted-sm modal-note">Projects live in an organization. Add an organization or start your private list first.</p>
          )}
        </Modal>
      )}
      {open === 'org' && (
        <Modal title="Add organization" onClose={close}>
          <NewOrgForm onDone={close} onCancel={close} />
        </Modal>
      )}
    </div>
  );
}
