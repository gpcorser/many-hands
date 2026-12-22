import { useState } from 'react';
import { Link } from 'react-router-dom';
import { db } from '../firebase.js';
import { useData } from '../lib/data.jsx';
import { useAction } from '../lib/errors.js';
import { PRIORITY, TITLE_MAX, TEXT_MAX } from '../lib/model.js';
import { assignableMembers } from '../lib/permissions.js';
import { createTask } from '../services/tasks.js';
import { ErrorNote, FormHead, Icons, Modal, OrgName, Segmented } from './ui.jsx';

const LAST_PROJECT = 'mh-last-project';

function rememberedProject(uid) {
  try {
    return localStorage.getItem(`${LAST_PROJECT}:${uid}`);
  } catch {
    return null;
  }
}

/**
 * "Add task": only a title is required. The project comes from the page when there is one,
 * otherwise from the only project, otherwise from the last one used (and can be changed).
 * forMe: on personal screens (Today, My tasks) a new task is yours unless you choose otherwise.
 */
export function AddTaskForm({ projectId: fixedProjectId, forMe = false, onClose, onAdded }) {
  const { uid, myProjects: projects, projectById, orgById, roster, can } = useData();
  // Only projects I'm on: seeing a project in the organization doesn't let me add tasks to it.
  const active = projects.filter((p) => p.status !== 'archived');
  const fallback = active.find((p) => p.id === rememberedProject(uid)) || active[0];
  const [projectId, setProjectId] = useState(fixedProjectId || fallback?.id || '');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [followUpDate, setFollowUpDate] = useState('');
  const [priority, setPriority] = useState('normal');
  const [assignee, setAssignee] = useState(forMe ? uid : '');
  const { busy, error, run } = useAction();

  const project = projectById.get(projectId);
  const people = project ? assignableMembers(can, project.id, roster(project.id)) : [];
  const assigneeValid = !assignee || people.some((m) => m.uid === assignee);

  const submit = (e) => {
    e.preventDefault();
    if (!project) return;
    run(async () => {
      await createTask(db, uid, {
        orgId: project.orgId,
        projectId: project.id,
        title,
        description,
        priority,
        dueDate: dueDate || null,
        followUpDate: followUpDate || null,
        assigneeId: assigneeValid ? assignee || null : null,
      });
      try {
        localStorage.setItem(`${LAST_PROJECT}:${uid}`, project.id);
      } catch {
        // Not remembering is fine.
      }
      onAdded?.(title.trim());
      onClose();
    });
  };

  if (!active.length && !fixedProjectId) {
    return (
      <Modal title="Add task" onClose={onClose}>
        <FormHead title="First, a project." subtitle="You add tasks to projects you're on. Start one (or your private personal list), or ask a project manager to add you to a project." />
        <div className="form">
          <Link to="/projects" className="pill pill-lg" onClick={onClose}>Go to Projects</Link>
        </div>
      </Modal>
    );
  }

  const projectOrg = project && orgById.size > 1 ? orgById.get(project.orgId) : null;
  const projectLabel = (p) => {
    const org = orgById.get(p.orgId);
    return org && orgById.size > 1 ? `${p.name} · ${org.name}` : p.name;
  };

  return (
    <Modal title="Add task" onClose={onClose}>
      <form className="form form-compact" aria-label="Add task" onSubmit={submit}>
        <label className="lbl">What needs doing?
          <input
            className="field"
            type="text"
            required
            autoFocus
            maxLength={TITLE_MAX}
            placeholder="e.g. Call the caterer"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>

        {fixedProjectId || active.length === 1 ? (
          <p className="muted-sm">Adding to <strong className="ent-project">{project ? project.name : 'this project'}</strong>{projectOrg && <> in <OrgName>{projectOrg.name}</OrgName></>}.</p>
        ) : (
          <label className="lbl">Project
            <select className="field select ent-project" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
              {active.map((p) => <option key={p.id} value={p.id}>{projectLabel(p)}</option>)}
            </select>
            {/* Native option lists can't be coloured reliably, so the choice is repeated here. */}
            {project && projectOrg && <span className="hint">In <OrgName>{projectOrg.name}</OrgName></span>}
          </label>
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
              {project && people.length <= 1 && (
                <span className="hint">Only project managers can assign tasks to other people.</span>
              )}
            </label>
          </div>
        </details>

        <ErrorNote>{error}</ErrorNote>
        <button type="submit" className="pill pill-lg" disabled={busy || !title.trim() || !project}>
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
