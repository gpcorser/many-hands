// A project's screen: its tasks, with + Task and Edit for owners and administrators of its organization, and
// a separate management area for archiving and moving. Project rosters and project roles are gone from the
// screen: they no longer grant anything (ADR-018). Everyone in the organization can read the project.
import { useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { db } from '../firebase.js';
import { useData } from '../lib/data.jsx';
import { useAction } from '../lib/errors.js';
import { canInvite, canManageProject } from '../lib/permissions.js';
import { byPriorityThenDue } from '../lib/today.js';
import { updateProject } from '../services/projects.js';
import { PageBar } from '../components/Layout.jsx';
import { TaskList } from '../components/cards.jsx';
import { CategoryBar, IncludeDone, TreeTools } from '../components/TaskTree.jsx';
import { DEFAULT_CATEGORY, filterByCategory } from '../lib/categories.js';
import { AddTaskHere, editProjectPath } from '../components/RowActions.jsx';
import { FinishMove, MoveProject } from '../components/MoveProject.jsx';
import { ConfirmDialog, DueBadge, ErrorNote, Icons, InfoTip, OrgName, StatusBadge } from '../components/ui.jsx';

// What the project's task list says when a category is empty.
const EMPTY = {
  todo: 'Nothing to do in this project.',
  waiting: 'Nothing in this project is waiting.',
  delegated: 'Nothing in this project is delegated outside Many Hands.',
  done: 'No finished tasks yet.',
};

/** Archive (confirmed first: it hides the project from the lists) or make active again. */
function ArchiveControl({ project, openCount }) {
  const [asking, setAsking] = useState(false);
  const restore = useAction();
  const archived = project.status === 'archived';
  if (archived) {
    return (
      <>
        <button type="button" className="pill pill-plain pill-sm" disabled={restore.busy}
          onClick={() => restore.run(() => updateProject(db, project.id, { status: 'active' }))}>Make active again</button>
        <ErrorNote>{restore.error}</ErrorNote>
      </>
    );
  }
  return (
    <>
      <span className="row-gap">
        <button type="button" className="pill pill-plain pill-sm" onClick={() => setAsking(true)}>Archive project</button>
        <InfoTip label="About archiving" text="Archived projects are kept with all their tasks and comments, and can be made active again. Projects are never deleted." />
      </span>
      {asking && (
        <ConfirmDialog title="Archive project?" confirmLabel="Archive project" onCancel={() => setAsking(false)}
          onConfirm={() => updateProject(db, project.id, { status: 'archived' })}>
          <p>The project <strong className="ent-project">{project.name}</strong> will be hidden from the task lists unless Include archived is on.</p>
          <p>{openCount ? `Its ${openCount} unfinished ${openCount === 1 ? 'task stays' : 'tasks stay'} as they are.` : 'Its tasks stay as they are.'} Nothing is deleted, and it can be made active again.</p>
        </ConfirmDialog>
      )}
    </>
  );
}

export default function ProjectDetail() {
  const { projectId } = useParams();
  const location = useLocation();
  const { projectById, orgById, tasksIn, tasksLoaded, can, setCurrentOrgId } = useData();
  // The same menu as the lists: To Do | Waiting | Delegated | Done, plus Include done for To Do.
  const [category, setCategory] = useState(DEFAULT_CATEGORY);
  const [includeDone, setIncludeDone] = useState(false);
  const project = projectById.get(projectId);

  if (!project) {
    return (
      <>
        <PageBar title="Project not available" back={{ to: '/projects', label: 'All Tasks' }} />
        <div className="page-body page-tight">
          <p className="muted">It may have been removed, or you aren't in its organization.</p>
        </div>
      </>
    );
  }

  const org = orgById.get(project.orgId);
  const manage = canManageProject(can, project);
  const all = tasksIn(project.id).slice().sort(byPriorityThenDue);
  // Unfinished first (each card says "Needs someone" when nobody holds it), finished after them with Include done.
  const shown = filterByCategory(all, category, { includeDone }).sort((a, b) => (a.status === 'done') - (b.status === 'done'));
  const openCount = all.filter((t) => t.status !== 'done').length;

  return (
    <>
      {/* Project name once (orange, in the bar); its organization once (blue) as the context line. */}
      <PageBar title={project.name} titleClass="ent-project" back={{ to: '/projects', label: 'All Tasks' }}
        sub={<OrgName>{org?.kind === 'personal' ? 'Personal · only you' : org?.name}</OrgName>}>
        <AddTaskHere project={project} />
        {manage && (
          <Link to={editProjectPath(project.id)} state={{ backgroundLocation: location }} className="icon-btn" aria-label={`Edit project ${project.name}`}>
            <Icons.edit width="22" height="22" />
          </Link>
        )}
      </PageBar>
      <div className="page-body page-tight">
        <FinishMove project={project} />
        {project.description && <p className="muted preline">{project.description}</p>}
        <span className="row-badges">
          {project.status === 'archived' && <StatusBadge status="archived" />}
          <DueBadge item={project} />
        </span>

        {!tasksLoaded(project.id) ? <p className="muted">Loading tasks…</p> : (
          <>
            <div className="stack-sm">
              <CategoryBar name="project-view" value={category} onChange={setCategory} />
              <TreeTools label="Project task filters"><IncludeDone category={category} checked={includeDone} onChange={setIncludeDone} /></TreeTools>
            </div>
            <TaskList tasks={shown} showProject={false} empty={EMPTY[category]} />
          </>
        )}

        {manage && (
          <section aria-labelledby="h-manage" className="today-section manage-area">
            <h2 id="h-manage" className="section-title">Manage project</h2>
            <ArchiveControl project={project} openCount={openCount} />
            <MoveProject project={project} />
            {canInvite(can, org) && (
              <Link to="/org#invite" onClick={() => setCurrentOrgId(org.id)} className="textlink small">Invite someone to <span className="ent-org">{org.name}</span><Icons.chevron /></Link>
            )}
          </section>
        )}
      </div>
    </>
  );
}
