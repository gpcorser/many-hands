// "Edit project" and "Edit organization": the same plain pattern as Edit task. The editable fields directly,
// the name once (as a field), Save and Cancel at the bottom and no Back button. Nothing is written until
// Save; Cancel discards the form. Both return to the screen it was opened from, which stays as it was
// underneath (filters, expansion, scroll). Archiving, moving, members and invitations stay on the project's
// and organization's own screens, not in this form.
import { useId, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { db } from '../firebase.js';
import { useData } from '../lib/data.jsx';
import { useAction } from '../lib/errors.js';
import { PROJECT_LABEL_HELP, TEXT_MAX, TITLE_MAX, orgFullName, shortLabelProblem } from '../lib/model.js';
import { canEditOrg, canManageProject } from '../lib/permissions.js';
import { hasUnsavedChanges } from '../lib/forms.js';
import { confirmLeave } from '../lib/unsaved.js';
import { updateProject } from '../services/projects.js';
import { updateOrganization } from '../services/orgs.js';
import { OrgFields, ShortLabelField } from '../components/CreateForms.jsx';
import { canGoBack } from '../components/Layout.jsx';
import { DateField, ErrorNote, Modal, OrgName, useUnsaved } from '../components/ui.jsx';

function useReturn(fallback) {
  const navigate = useNavigate();
  const location = useLocation();
  return () => {
    if (location.state?.backgroundLocation && canGoBack()) navigate(-1);
    else navigate(fallback);
  };
}

function Unavailable({ what, onReturn }) {
  return (
    <Modal title={what} variant="panel" closeLabel="‹ Back" onClose={onReturn} page>
      <div className="panel-body gone">
        <h1>You can't edit this {what.toLowerCase()}.</h1>
        <p className="muted">It may have been removed, or only its organization's owners and administrators can edit it.</p>
      </div>
    </Modal>
  );
}

function EditForm({ title, onSave, onReturn, dirty, busy, error, children }) {
  const ids = useId();
  useUnsaved(dirty && !busy);
  const leave = () => { if (confirmLeave()) onReturn(); };
  return (
    <Modal title={title} variant="panel" page bar={false} onClose={leave}>
      <div className="panel-body">
        <form className="edit-form" aria-labelledby={`${ids}-h`} onSubmit={(e) => { e.preventDefault(); onSave(); }} noValidate>
          <h1 id={`${ids}-h`} tabIndex={-1}>{title}</h1>
          {children}
          <ErrorNote>{error}</ErrorNote>
          <div className="form-actions">
            <button type="submit" className="pill" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
            <button type="button" className="pill pill-plain" disabled={busy} onClick={onReturn}>Cancel</button>
          </div>
        </form>
      </div>
    </Modal>
  );
}

const projectValues = (p) => ({ name: p.name || '', description: p.description || '', shortLabel: p.shortLabel || '', dueDate: p.dueDate || '' });

function ProjectForm({ project, org, onReturn }) {
  const ids = useId();
  const [initial] = useState(() => projectValues(project));
  const [form, setForm] = useState(initial);
  const [tried, setTried] = useState(false);
  const { busy, error, run } = useAction();
  const set = (field) => (value) => setForm((f) => ({ ...f, [field]: value }));
  const dirty = hasUnsavedChanges(initial, form);
  const nameProblem = tried && !form.name.trim() ? 'Enter a name.' : '';
  const save = () => {
    setTried(true);
    if (!form.name.trim() || shortLabelProblem(form.shortLabel)) return;
    // Only what changed in the form, so a change saved meanwhile to another field stays.
    const patch = {};
    if (form.name.trim() !== initial.name.trim()) patch.name = form.name.trim();
    if (form.description.trim() !== initial.description.trim()) patch.description = form.description.trim();
    if (form.shortLabel.trim() !== initial.shortLabel.trim()) patch.shortLabel = form.shortLabel;
    if (form.dueDate !== initial.dueDate) patch.dueDate = form.dueDate || null;
    run(async () => {
      if (Object.keys(patch).length) await updateProject(db, project.id, patch);
      onReturn();
    });
  };
  return (
    <EditForm title="Edit project" onSave={save} onReturn={onReturn} dirty={dirty} busy={busy} error={error}>
      <p className="where-line">In <OrgName>{orgFullName(org)}</OrgName></p>
      <div className="lbl">
        <label htmlFor={`${ids}-name`}>Name</label>
        <input id={`${ids}-name`} className="field" required maxLength={TITLE_MAX} value={form.name} onChange={(e) => set('name')(e.target.value)}
          aria-invalid={nameProblem ? 'true' : undefined} aria-describedby={nameProblem ? `${ids}-name-err` : undefined} />
        {nameProblem && <span id={`${ids}-name-err`} className="field-error" role="alert">{nameProblem}</span>}
      </div>
      <label className="lbl">Description
        <textarea className="field" rows={3} maxLength={TEXT_MAX} value={form.description} onChange={(e) => set('description')(e.target.value)} />
      </label>
      <ShortLabelField value={form.shortLabel} onChange={set('shortLabel')} idPrefix={`${ids}-p`} example="SPRING" help={PROJECT_LABEL_HELP} />
      <DateField label="Due date" optional value={form.dueDate} onChange={set('dueDate')} />
    </EditForm>
  );
}

export function EditProject() {
  const { projectId } = useParams();
  const { projectById, orgById, can } = useData();
  const back = useReturn(`/projects/${projectId}`);
  const project = projectById.get(projectId);
  if (!project || !canManageProject(can, project)) return <Unavailable what="Project" onReturn={back} />;
  return <ProjectForm key={project.id} project={project} org={orgById.get(project.orgId)} onReturn={back} />;
}

function OrgForm({ org, onReturn }) {
  const [initial] = useState(() => ({ name: org.name || '', shortLabel: org.shortLabel || '' }));
  const [name, setName] = useState(initial.name);
  const [label, setLabel] = useState(initial.shortLabel);
  const [tried, setTried] = useState(false);
  const { busy, error, run } = useAction();
  const dirty = hasUnsavedChanges(initial, { name, shortLabel: label });
  const save = () => {
    setTried(true);
    if (!name.trim() || shortLabelProblem(label)) return;
    run(async () => {
      if (dirty) await updateOrganization(db, org.id, { name, shortLabel: label });
      onReturn();
    });
  };
  return (
    <EditForm title="Edit organization" onSave={save} onReturn={onReturn} dirty={dirty} busy={busy} error={error}>
      <OrgFields name={name} setName={setName} label={label} setLabel={setLabel} idPrefix="edit-org" />
      {tried && !name.trim() && <span className="field-error" role="alert">Enter a name.</span>}
    </EditForm>
  );
}

export function EditOrg() {
  const { orgId } = useParams();
  const { orgById, can } = useData();
  const back = useReturn('/org');
  const org = orgById.get(orgId);
  if (!org || !canEditOrg(can, org)) return <Unavailable what="Organization" onReturn={back} />;
  return <OrgForm key={org.id} org={org} onReturn={back} />;
}
