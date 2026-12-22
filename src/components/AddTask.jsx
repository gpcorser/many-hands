import { useId, useState } from 'react';
import { db } from '../firebase.js';
import { useAuth } from '../lib/auth.jsx';
import { useData } from '../lib/data.jsx';
import { useAction } from '../lib/errors.js';
import { PRIORITY, TITLE_MAX, TEXT_MAX, orgFullName, personalOrgId, personalTasksProjectId } from '../lib/model.js';
import { addTaskTargets, projectForOrg, targetProblem } from '../lib/addTask.js';
import { assignableMembers } from '../lib/permissions.js';
import { ensurePersonalTasks } from '../services/projects.js';
import { createTask } from '../services/tasks.js';
import { ErrorNote, FormHead, Icons, InfoTip, Modal, Segmented } from './ui.jsx';

/**
 * "Add task": only a title is required.
 * - From a project (projectId): that project, shown with its organization, not changeable here.
 * - Anywhere else: starts in the private Personal workspace and its default project every time it opens.
 *   Another organization can be chosen, then a project in it; changing the organization clears a project
 *   that belongs to the old one. Nothing is saved until Add task.
 * forMe: on My tasks a new task is yours unless you choose otherwise.
 */
export function AddTaskForm({ projectId: fixedProjectId, forMe = false, onClose, onAdded }) {
  const { card } = useAuth();
  const { uid, orgs, myProjects, projectById, orgById, roster, can } = useData();
  const ids = useId();
  const targets = fixedProjectId ? [] : addTaskTargets({ uid, orgs, myProjects });
  const [orgId, setOrgId] = useState(() => (fixedProjectId ? projectById.get(fixedProjectId)?.orgId || '' : personalOrgId(uid)));
  const [projectId, setProjectId] = useState(() => fixedProjectId || projectForOrg(targets[0]));
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [followUpDate, setFollowUpDate] = useState('');
  const [priority, setPriority] = useState('normal');
  const [assignee, setAssignee] = useState(forMe ? uid : '');
  const { busy, error, run } = useAction();

  const target = targets.find((t) => t.org.id === orgId);
  const choice = fixedProjectId ? projectById.get(fixedProjectId) : target?.projects.find((p) => p.id === projectId);
  const existing = choice && !choice.missing ? projectById.get(choice.id) : null;
  // A project from another organization can't be used, even for a moment after switching.
  const problem = fixedProjectId ? '' : targetProblem(targets, orgId, projectId);
  const consistent = Boolean(choice) && choice.orgId === orgId && !problem;
  const people = existing ? assignableMembers(can, existing.id, roster(existing.id)) : [{ uid, name: 'Me' }];
  const assigneeValid = !assignee || people.some((m) => m.uid === assignee);

  const changeOrg = (next) => {
    setOrgId(next);
    setProjectId(projectForOrg(targets.find((t) => t.org.id === next)));
    if (assignee && assignee !== uid) setAssignee(forMe ? uid : '');
  };

  const submit = (e) => {
    e.preventDefault();
    if (!consistent) return;
    run(async () => {
      if (choice.missing || !orgById.has(choice.orgId)) {
        // Only ever the signed-in account's own Personal workspace and its default project.
        await ensurePersonalTasks(db, uid, card, { org: orgById.has(personalOrgId(uid)), project: projectById.has(personalTasksProjectId(uid)) });
      }
      await createTask(db, uid, {
        orgId: choice.orgId,
        projectId: choice.id,
        title,
        description,
        priority,
        dueDate: dueDate || null,
        followUpDate: followUpDate || null,
        assigneeId: assigneeValid ? assignee || null : null,
      });
      onAdded?.(title.trim());
      onClose();
    });
  };

  if (fixedProjectId && !choice) {
    return (
      <Modal title="Add task" onClose={onClose}>
        <FormHead title="Project not available." subtitle="It may have been archived or moved. Close this and open the project again." />
      </Modal>
    );
  }

  const fixedOrg = fixedProjectId ? orgById.get(choice.orgId) : null;

  return (
    <Modal title="Add task" onClose={onClose}>
      <form className="form form-compact" aria-label="Add task" onSubmit={submit}>
        <label className="lbl">What needs doing?
          <input className="field" type="text" required autoFocus maxLength={TITLE_MAX} placeholder="e.g. Call the caterer"
            value={title} onChange={(e) => setTitle(e.target.value)} />
        </label>

        {fixedProjectId ? (
          // From a project page: the destination is that project. Shown, not editable.
          <div className="where-fixed">
            <div className="lbl"><span id={`${ids}-o`}>Organization</span>
              <p className="field field-readonly ent-org" aria-labelledby={`${ids}-o`}>{orgFullName(fixedOrg)}</p>
            </div>
            <div className="lbl"><span id={`${ids}-p`}>Project</span>
              <p className="field field-readonly ent-project" aria-labelledby={`${ids}-p`}>{choice.name}</p>
            </div>
          </div>
        ) : (
          <div className="two-col">
            <div className="lbl">
              <span className="lbl-row">
                <label htmlFor={`${ids}-org`}>Organization</label>
                <InfoTip label="Where new tasks go" text="New tasks start in Personal, which only you can see. Choose an organization to add the task to one of its projects instead." />
              </span>
              <select id={`${ids}-org`} className="field select ent-org" value={orgId} onChange={(e) => changeOrg(e.target.value)}>
                {targets.map((t) => <option key={t.org.id} value={t.org.id}>{orgFullName(t.org)}</option>)}
              </select>
            </div>
            <label className="lbl" htmlFor={`${ids}-project`}>Project
              <select id={`${ids}-project`} className="field select ent-project" required value={consistent ? projectId : ''}
                onChange={(e) => setProjectId(e.target.value)} aria-invalid={!consistent ? 'true' : undefined}>
                {!consistent && <option value="" disabled>Choose a project</option>}
                {target?.projects.map((p) => <option key={p.id} value={p.id}>{p.name}{p.missing ? ' (new)' : ''}</option>)}
              </select>
            </label>
          </div>
        )}
        {!fixedProjectId && !consistent && (
          <p className="field-error" role="alert">{problem}</p>
        )}

        <details className="more-details">
          <summary className="textlink">More details (optional)</summary>
          <div className="stack-md more-details-body">
            <label className="lbl">Description
              <textarea className="field" rows={3} maxLength={TEXT_MAX} value={description} onChange={(e) => setDescription(e.target.value)} />
            </label>
            <div className="two-col">
              <label className="lbl">Due date
                <input className="field" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
              </label>
              <label className="lbl">Follow up on
                <input className="field" type="date" value={followUpDate} onChange={(e) => setFollowUpDate(e.target.value)} />
              </label>
            </div>
            <Segmented label="Priority" name="add-priority" options={PRIORITY} value={priority} onChange={setPriority} />
            <label className="lbl">Who is responsible?
              <select className="field select" value={assigneeValid ? assignee : ''} onChange={(e) => setAssignee(e.target.value)}>
                <option value="">Nobody yet (anyone in the project can take it)</option>
                {people.map((m) => <option key={m.uid} value={m.uid}>{m.uid === uid ? 'Me' : m.name}</option>)}
              </select>
              {existing && people.length <= 1 && orgById.get(existing.orgId)?.kind === 'org' && (
                <span className="hint">Only project managers can assign tasks to other members.</span>
              )}
            </label>
          </div>
        </details>

        <ErrorNote>{error}</ErrorNote>
        <button type="submit" className="pill pill-lg" disabled={busy || !title.trim() || !consistent}>
          {busy ? 'Adding…' : 'Add task'}
        </button>
      </form>
    </Modal>
  );
}

/** The prominent Add task button, with a short confirmation after adding. */
// compact: a small pill for a page bar instead of a full-width banner.
export function AddTaskButton({ projectId, forMe, compact = false }) {
  const [open, setOpen] = useState(false);
  const [added, setAdded] = useState('');
  return (
    <div className={compact ? 'add-task add-task-compact' : 'add-task'}>
      <button type="button" className={`pill ${compact ? 'pill-sm' : 'pill-lg'} add-task-btn`} onClick={() => { setAdded(''); setOpen(true); }}>
        <Icons.plus />
        <span className="add-label">Add task</span>
      </button>
      <p className="sr-live" role="status" aria-live="polite">{added && `Added “${added}”.`}</p>
      {open && <AddTaskForm projectId={projectId} forMe={forMe} onClose={() => setOpen(false)} onAdded={setAdded} />}
    </div>
  );
}
