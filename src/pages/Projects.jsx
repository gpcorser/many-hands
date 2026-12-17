import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { db } from '../firebase.js';
import { useAuth } from '../lib/auth.jsx';
import { useData } from '../lib/data.jsx';
import { useAction } from '../lib/errors.js';
import { isOrgAdminRole } from '../lib/permissions.js';
import { personalOrgId } from '../lib/model.js';
import { createOrganization, createPersonalWorkspace } from '../services/orgs.js';
import { addProjectMember, createProject } from '../services/projects.js';
import { OrgSwitcher, PageHead, TopBar } from '../components/Layout.jsx';
import { ProjectCard } from '../components/cards.jsx';
import { ErrorNote, Icons } from '../components/ui.jsx';

// A one-field form that opens from a button: keeps the screen short until it's needed.
function InlineCreate({ buttonLabel, fieldLabel, placeholder, submitLabel, onCreate }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const { busy, error, run } = useAction();
  if (!open) {
    return <button type="button" className="pill pill-plain" onClick={() => setOpen(true)}>{buttonLabel}</button>;
  }
  return (
    <form className="inline-create" onSubmit={(e) => { e.preventDefault(); run(async () => { await onCreate(name.trim()); setName(''); setOpen(false); }); }}>
      <label className="lbl">{fieldLabel}
        <input className="field" autoFocus required maxLength={80} placeholder={placeholder} value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <ErrorNote>{error}</ErrorNote>
      <div className="row-gap">
        <button type="submit" className="pill" disabled={busy || !name.trim()}>{busy ? 'Saving…' : submitLabel}</button>
        <button type="button" className="textlink" onClick={() => setOpen(false)}>Cancel</button>
      </div>
    </form>
  );
}

/** For people with nothing yet: a private list, a new organization, or an invitation. */
export function GetStarted() {
  const { user, card } = useAuth();
  const { orgById, currentOrg, setCurrentOrgId } = useData();
  const navigate = useNavigate();
  const { busy, error, run } = useAction();
  const hasPersonal = orgById.has(personalOrgId(user.uid));

  const startPersonal = () => run(async () => {
    const orgId = hasPersonal ? personalOrgId(user.uid) : await createPersonalWorkspace(db, user.uid, card);
    const projectId = await createProject(db, user.uid, orgId, { name: 'My list' });
    setCurrentOrgId(orgId);
    navigate(`/projects/${projectId}`);
  });

  return (
    <div className="page-body get-started">
      <p className="lede-sm">You aren't in any projects yet. Pick one way to start:</p>
      <div className="choice">
        <h2>Keep a private list</h2>
        <p className="muted">Only you can ever see it.</p>
        <button type="button" className="pill" onClick={startPersonal} disabled={busy}>{busy ? 'Starting…' : 'Start my private list'}</button>
        <ErrorNote>{error}</ErrorNote>
      </div>
      {currentOrg && currentOrg.kind === 'org' && (
        <div className="choice">
          <h2>Start a project in {currentOrg.name}</h2>
          <p className="muted">You'll manage it and choose who joins.</p>
          <InlineCreate
            buttonLabel="New project"
            fieldLabel="Project name"
            placeholder="e.g. Spring clean-up"
            submitLabel="Create project"
            onCreate={async (name) => navigate(`/projects/${await createProject(db, user.uid, currentOrg.id, { name })}`)}
          />
        </div>
      )}
      <div className="choice">
        <h2>Start an organization</h2>
        <p className="muted">For a club, association or team. You'll be its owner and can invite people.</p>
        <InlineCreate
          buttonLabel="New organization"
          fieldLabel="Organization name"
          placeholder="e.g. Neighborhood Garden Club"
          submitLabel="Create organization"
          onCreate={async (name) => setCurrentOrgId(await createOrganization(db, user.uid, card, name))}
        />
      </div>
      <div className="choice">
        <h2>Joining someone else's?</h2>
        <p className="muted">Ask them to invite the email you signed up with, then check your invitations.</p>
        <Link to="/invites" className="textlink">Check invitations<Icons.chevron /></Link>
      </div>
    </div>
  );
}

export default function Projects() {
  const { user } = useAuth();
  const { currentOrg, projectsIn, allProjectsIn, orgRole } = useData();
  const navigate = useNavigate();
  const [showArchived, setShowArchived] = useState(false);
  const { busy, error, run } = useAction();

  if (!currentOrg) {
    return (
      <>
        <TopBar>Projects</TopBar>
        <PageHead title="Projects." />
        <GetStarted />
      </>
    );
  }

  const mine = projectsIn(currentOrg.id);
  const active = mine.filter((p) => p.status !== 'archived');
  const archived = mine.filter((p) => p.status === 'archived');
  const isAdmin = isOrgAdminRole(orgRole(currentOrg.id));
  const joinedIds = new Set(mine.map((p) => p.id));
  const others = isAdmin ? allProjectsIn(currentOrg.id).filter((p) => !joinedIds.has(p.id)) : [];
  const personal = currentOrg.kind === 'personal';

  const join = (project) => run(() => addProjectMember(db, user.uid, { projectId: project.id, orgId: currentOrg.id, uid: user.uid, role: 'manager' }));

  return (
    <>
      <TopBar>Projects</TopBar>
      <PageHead eyebrow={personal ? 'Personal · only you' : currentOrg.name} title="Projects.">
        <OrgSwitcher />
      </PageHead>
      <div className="page-body">
        {active.length ? (
          <div className="grid grid-projects">{active.map((p) => <ProjectCard key={p.id} project={p} />)}</div>
        ) : (
          <p className="empty">You're not in any active projects here yet.</p>
        )}

        <InlineCreate
          buttonLabel="+ New project"
          fieldLabel="Project name"
          placeholder="e.g. Spring clean-up"
          submitLabel="Create project"
          onCreate={async (name) => navigate(`/projects/${await createProject(db, user.uid, currentOrg.id, { name })}`)}
        />

        {archived.length > 0 && (
          <div className="stack-md">
            <button type="button" className="textlink" aria-expanded={showArchived} onClick={() => setShowArchived(!showArchived)}>
              {showArchived ? 'Hide' : 'Show'} {archived.length} archived {archived.length === 1 ? 'project' : 'projects'}
            </button>
            {showArchived && <div className="grid grid-projects">{archived.map((p) => <ProjectCard key={p.id} project={p} />)}</div>}
          </div>
        )}

        {others.length > 0 && (
          <section aria-labelledby="h-others" className="stack-md">
            <h2 id="h-others" className="section-title">Other projects in {currentOrg.name}</h2>
            <p className="muted-sm">As an {orgRole(currentOrg.id) === 'owner' ? 'owner' : 'administrator'} you can see these exist. Their tasks stay private until you join, and joining shows on the project's member list.</p>
            <ul className="plain-list">
              {others.map((p) => (
                <li key={p.id} className="plain-row">
                  <span>{p.name}{p.status === 'archived' && ' (archived)'}</span>
                  <button type="button" className="pill pill-sm pill-plain" disabled={busy} onClick={() => join(p)}>Join</button>
                </li>
              ))}
            </ul>
            <ErrorNote>{error}</ErrorNote>
          </section>
        )}

        {!personal && (
          <p className="quick-links">
            <Link to="/org" className="textlink">{isAdmin ? 'Members and invitations' : 'About this organization'}<Icons.chevron /></Link>
          </p>
        )}
      </div>
    </>
  );
}
