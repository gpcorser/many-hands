import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { db } from '../firebase.js';
import { useData } from '../lib/data.jsx';
import { useAction } from '../lib/errors.js';
import { PROJECT_LABEL_HELP, PROJECT_ROLE, TITLE_MAX, TEXT_MAX, orgFullName, shortLabelProblem } from '../lib/model.js';
import { ShortLabelField } from './Projects.jsx';
import { canJoinProject, canManageProject, isOrgAdminRole } from '../lib/permissions.js';
import { byPriorityThenDue } from '../lib/today.js';
import { addProjectMember, removeProjectMember, setProjectRole, updateProject } from '../services/projects.js';
import { PageBar } from '../components/Layout.jsx';
import { TaskList } from '../components/cards.jsx';
import { AddTaskButton } from '../components/AddTask.jsx';
import { FinishMove, MoveProject } from '../components/MoveProject.jsx';
import { Avatar, ConfirmRow, DateField, DueBadge, ErrorNote, Icons, InfoTip, OrgName, StatusBadge, firstName } from '../components/ui.jsx';
import PersonAvatar from '../components/PersonAvatar.jsx';

function Group({ id, title, tasks, empty }) {
  return (
    <section aria-labelledby={id} className="today-section">
      <h2 id={id} className="section-title">{title}{tasks.length > 0 && <span className="count">{tasks.length}</span>}</h2>
      <TaskList tasks={tasks} showProject={false} empty={empty} />
    </section>
  );
}

function MemberRow({ project, member, manage, isMe }) {
  const { busy, error, run } = useAction();
  const [confirming, setConfirming] = useState(false);
  return (
    <li className="plain-row member-row">
      <Link to={isMe ? '/me' : `/people/${member.uid}?org=${encodeURIComponent(project.orgId)}`} className="member-row-main">
        <PersonAvatar uid={member.uid} name={member.name} orgId={project.orgId} size={32} />
        <span className="member-row-text">
          <strong>{member.name}{isMe && ' (you)'}</strong>
          {!manage && <span className="muted-sm"> · {PROJECT_ROLE[member.role]}</span>}
        </span>
      </Link>
      {manage && !confirming && (
        <span className="row-gap">
          <label className="sr-only" htmlFor={`role-${member.uid}`}>Role for {member.name}</label>
          <select id={`role-${member.uid}`} className="field select field-sm" value={member.role} disabled={busy}
            onChange={(e) => run(() => setProjectRole(db, project.id, member.uid, e.target.value))}>
            {Object.entries(PROJECT_ROLE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <button type="button" className="textlink small danger" onClick={() => setConfirming(true)}>Remove</button>
        </span>
      )}
      {confirming && (
        <ConfirmRow
          question={`Remove ${member.name} from this project? ${firstName(member.name)} can no longer change its tasks; tasks assigned to ${firstName(member.name)} stay assigned until a manager reassigns them.`}
          confirmLabel="Remove"
          cancelLabel="Cancel"
          busy={busy}
          onConfirm={() => run(() => removeProjectMember(db, project.id, member.uid))}
          onCancel={() => setConfirming(false)}
        />
      )}
      <ErrorNote>{error}</ErrorNote>
    </li>
  );
}

function Members({ project, manage }) {
  const { uid, roster, directory, orgRole, orgById } = useData();
  const members = roster(project.id);
  const inProject = new Set(members.map((m) => m.uid));
  const candidates = directory(project.orgId).filter((m) => !inProject.has(m.uid));
  const [pick, setPick] = useState('');
  const [role, setRole] = useState('contributor');
  const { busy, error, run } = useAction();
  const [adding, setAdding] = useState(false);
  const org = orgById.get(project.orgId);
  const canInvite = org?.kind === 'org' && isOrgAdminRole(orgRole(project.orgId));

  const add = (e) => {
    e.preventDefault();
    if (!pick) return;
    run(async () => {
      await addProjectMember(db, uid, { projectId: project.id, orgId: project.orgId, uid: pick, role });
      setPick('');
    });
  };

  return (
    <section aria-labelledby="h-members" className="today-section">
      <div className="sec-head">
        <InfoTip label="Who can see and change this project"
          text={org?.kind === 'org'
            ? `Everyone in ${org.name} can see this project and its tasks. Only the people listed here can add, take or change tasks.`
            : 'This is your personal workspace: only you can see it.'}>
          {(button) => <h2 id="h-members" className="section-title">People on this project<span className="count">{members.length}</span>{button}</h2>}
        </InfoTip>
        {manage && org?.kind === 'org' && candidates.length > 0 && !adding && (
          <button type="button" className="pill pill-sm pill-plain" onClick={() => setAdding(true)}><Icons.plus width="18" height="18" />Add member</button>
        )}
      </div>
      <ul className="row-list">
        {members.map((m) => <MemberRow key={m.uid} project={project} member={m} manage={manage} isMe={m.uid === uid} />)}
      </ul>
      {manage && org?.kind === 'org' && (
        candidates.length ? adding && (
          <form className="inline-create" onSubmit={add} aria-label="Add someone to this project">
            <label className="lbl">Add someone from <OrgName>{org.name}</OrgName>
              <select className="field select" value={pick} onChange={(e) => setPick(e.target.value)}>
                <option value="">Choose a person…</option>
                {candidates.map((m) => <option key={m.uid} value={m.uid}>{m.name}</option>)}
              </select>
            </label>
            <label className="lbl">Project role
              <select className="field select" value={role} onChange={(e) => setRole(e.target.value)}>
                {Object.entries(PROJECT_ROLE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </label>
            <ErrorNote>{error}</ErrorNote>
            <div className="row-gap">
              <button type="submit" className="pill pill-sm" disabled={busy || !pick}>{busy ? 'Adding…' : 'Add to project'}</button>
              <button type="button" className="textlink" onClick={() => setAdding(false)}>Cancel</button>
            </div>
          </form>
        ) : (
          <p className="muted-sm">Everyone in <OrgName>{org.name}</OrgName> is already in this project.</p>
        )
      )}
      {canInvite && (
        <Link to={`/org?invite=${project.id}`} className="textlink small">Invite a new member to this project<Icons.chevron /></Link>
      )}
    </section>
  );
}

function Settings({ project, org }) {
  const [name, setName] = useState(project.name);
  const [description, setDescription] = useState(project.description || '');
  const [dueDate, setDueDate] = useState(project.dueDate || '');
  const [label, setLabel] = useState(project.shortLabel || '');
  const [saved, setSaved] = useState(false);
  const { busy, error, run } = useAction();
  // Pick up saved changes (mine or another manager's) without remounting, so the panel stays open and
  // "Saved." stays visible after Save.
  const version = project.updatedAt?.toMillis?.() ?? 0;
  useEffect(() => {
    setName(project.name);
    setDescription(project.description || '');
    setDueDate(project.dueDate || '');
    setLabel(project.shortLabel || '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version]);
  const bad = Boolean(shortLabelProblem(label));
  const save = (e) => {
    e.preventDefault();
    if (bad) return;
    setSaved(false);
    run(async () => {
      await updateProject(db, project.id, { name: name.trim(), description: description.trim(), dueDate: dueDate || null, shortLabel: label });
      setSaved(true);
    });
  };
  const archived = project.status === 'archived';
  return (
    <details className="more-details settings">
      <summary className="textlink">Project settings</summary>
      <form className="stack-sm more-details-body" onSubmit={save} aria-label="Project settings">
        {/* Shown, not edited here: moving a project is its own action below ("Move to organization"). */}
        <div className="lbl">
          <span id={`org-of-${project.id}`}>Organization</span>
          <p className="field field-readonly ent-org" aria-labelledby={`org-of-${project.id}`}>{orgFullName(org)}</p>
        </div>
        <label className="lbl">Name
          <input className="field" required maxLength={TITLE_MAX} value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="lbl">Description
          <textarea className="field" rows={2} maxLength={TEXT_MAX} value={description} onChange={(e) => setDescription(e.target.value)} />
        </label>
        <ShortLabelField value={label} onChange={setLabel} idPrefix={`proj-${project.id}`} example="SPRING" help={PROJECT_LABEL_HELP} />
        <DateField label="Due date" optional value={dueDate} onChange={setDueDate} />
        <ErrorNote>{error}</ErrorNote>
        {saved && <div role="status" className="saved-note">Saved.</div>}
        <div className="row-gap">
          <button type="submit" className="pill pill-sm" disabled={busy || bad}>Save</button>
          <button type="button" className="textlink" disabled={busy}
            onClick={() => run(() => updateProject(db, project.id, { status: archived ? 'active' : 'archived' }))}>
            {archived ? 'Make active again' : 'Archive project'}
          </button>
          <InfoTip label="About archiving" text="Projects are archived rather than deleted, so their history is kept." />
        </div>
      </form>
    </details>
  );
}

export default function ProjectDetail() {
  const { projectId } = useParams();
  const { uid, projectById, orgById, tasksIn, tasksLoaded, can, projectRole } = useData();
  const navigate = useNavigate();
  const [showDone, setShowDone] = useState(false);
  const leave = useAction();
  const join = useAction();
  const project = projectById.get(projectId);

  if (!project) {
    return (
      <>
        <PageBar title="Project not available" back={{ to: '/projects', label: 'Projects' }} />
        <div className="page-body page-tight">
          <p className="muted">It may have been removed, or you aren't in its organization.</p>
        </div>
      </>
    );
  }

  const org = orgById.get(project.orgId);
  const manage = canManageProject(can, project);
  const all = tasksIn(project.id).slice().sort(byPriorityThenDue);
  const open = all.filter((t) => t.status !== 'done');
  const groups = {
    unclaimed: open.filter((t) => !t.assigneeId),
    todo: open.filter((t) => t.assigneeId && t.status === 'todo'),
    doing: open.filter((t) => t.assigneeId && t.status === 'doing'),
    waiting: open.filter((t) => t.assigneeId && t.status === 'waiting'),
  };
  const done = all.filter((t) => t.status === 'done');
  const myRole = projectRole(project.id);
  const amManager = myRole === 'manager';

  return (
    <>
      {/* Project name once (orange, in the bar); its organization once (blue) as the context line. */}
      <PageBar title={project.name} titleClass="ent-project" back={{ to: '/projects', label: 'Projects' }}
        sub={<OrgName>{org?.kind === 'personal' ? 'Personal · only you' : org?.name}</OrgName>}>
        {myRole && <AddTaskButton projectId={project.id} compact />}
      </PageBar>
      <div className="page-body page-tight">
        <FinishMove project={project} />
        {project.description && <p className="muted preline">{project.description}</p>}
        <span className="row-badges">
          {project.status === 'archived' && <StatusBadge status="archived" />}
          <DueBadge item={project} />
          <span className="badge tone-todo">You: {myRole ? (amManager ? 'Project manager' : 'Contributor') : 'Can view'}</span>
        </span>
        {!myRole && (
          <div className="note-box stack-sm" role="note">
            <p>View only. Adding, taking or changing tasks needs a place on this project.</p>
            {canJoinProject(can, project) ? (
              <>
                <button type="button" className="pill pill-sm" disabled={join.busy}
                  onClick={() => join.run(() => addProjectMember(db, uid, { projectId: project.id, orgId: project.orgId, uid, role: 'manager' }))}>
                  {join.busy ? 'Joining…' : 'Join as project manager'}
                </button>
                <ErrorNote>{join.error}</ErrorNote>
              </>
            ) : <p className="muted-sm">Ask one of its project managers to add you.</p>}
          </div>
        )}

        {!tasksLoaded(project.id) ? <p className="muted">Loading tasks…</p> : (
          <>
            {open.length === 0 && <p className="empty">No open tasks.</p>}
            {groups.unclaimed.length > 0 && <Group id="g-unclaimed" title="Needs someone" tasks={groups.unclaimed} />}
            {groups.todo.length > 0 && <Group id="g-todo" title="To do" tasks={groups.todo} />}
            {groups.doing.length > 0 && <Group id="g-doing" title="In progress" tasks={groups.doing} />}
            {groups.waiting.length > 0 && <Group id="g-waiting" title="Waiting" tasks={groups.waiting} />}
            {done.length > 0 && (
              <div className="stack-md">
                <button type="button" className="textlink" aria-expanded={showDone} onClick={() => setShowDone(!showDone)}>
                  {showDone ? 'Hide' : 'Show'} {done.length} done {done.length === 1 ? 'task' : 'tasks'}
                </button>
                {showDone && <TaskList tasks={done} showProject={false} />}
              </div>
            )}
          </>
        )}

        <Members project={project} manage={manage} />

        {manage && <Settings key={project.id} project={project} org={org} />}
        <MoveProject project={project} />

        {org?.kind === 'org' && myRole && (
          <div className="stack-md">
            <button type="button" className="textlink muted-link" disabled={leave.busy}
              onClick={() => leave.run(async () => { await removeProjectMember(db, project.id, uid); navigate('/projects'); })}>
              Leave this project
            </button>
            <ErrorNote>{leave.error}</ErrorNote>
          </div>
        )}
      </div>
    </>
  );
}
