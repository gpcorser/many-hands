import { Link, Outlet, useNavigate } from 'react-router-dom';
import { db } from '../firebase.js';
import { useAuth } from '../lib/auth.jsx';
import { useData } from '../lib/data.jsx';
import { useAction } from '../lib/errors.js';
import { ORG_ROLE, personalOrgId } from '../lib/model.js';
import { createPersonalWorkspace } from '../services/orgs.js';
import { createProject } from '../services/projects.js';
import { PageHead, TopBar } from '../components/Layout.jsx';
import { Avatar, ErrorNote, Icons, ThemeSwitch, firstName } from '../components/ui.jsx';
import { useTheme } from '../lib/theme.jsx';
import { DetailRows } from './Person.jsx';

export default function Me() {
  const { user, member, card, isAdmin, emailVerified, logOut } = useAuth();
  const { dark, toggle } = useTheme();
  const { orgs, setCurrentOrgId } = useData();
  const navigate = useNavigate();
  const { busy, error, run } = useAction();
  const hasPersonal = orgs.some((o) => o.id === personalOrgId(user.uid));

  const openOrg = (org) => {
    setCurrentOrgId(org.id);
    navigate(org.kind === 'personal' ? '/projects' : '/org');
  };
  const startPersonal = () => run(async () => {
    const orgId = await createPersonalWorkspace(db, user.uid, card);
    const projectId = await createProject(db, user.uid, orgId, { name: 'My list' });
    setCurrentOrgId(orgId);
    navigate(`/projects/${projectId}`);
  });

  return (
    <>
      <TopBar>Me</TopBar>
      <PageHead title={`Hi, ${firstName(member.name)}.`}>
        <Avatar id={user.uid} name={member.name} size={64} />
        <Link to="/me/edit" className="pill pill-sm pill-plain">Edit profile</Link>
      </PageHead>
      <div className="page-body">
        <DetailRows member={member} />
        {!emailVerified && (
          <p className="muted-sm">Your email isn't confirmed yet. You'll need to confirm it to accept invitations. <Link to="/invites">Confirm it</Link></p>
        )}

        <section aria-labelledby="h-orgs" className="today-section">
          <h2 id="h-orgs" className="section-title">Your organizations</h2>
          {orgs.length ? (
            <ul className="plain-list">
              {orgs.map((o) => (
                <li key={o.id}>
                  <button type="button" className="person-row" onClick={() => openOrg(o)}>
                    <span className="stack-xs person-row-text">
                      <strong className="ent-org">{o.kind === 'personal' ? 'Personal' : o.name}</strong>
                      <span className="muted-sm">{o.kind === 'personal' ? 'Only you can see this' : ORG_ROLE[o.role]}</span>
                    </span>
                    <Icons.chevron />
                  </button>
                </li>
              ))}
            </ul>
          ) : <p className="muted">None yet.</p>}
          {!hasPersonal && (
            <button type="button" className="pill pill-plain" onClick={startPersonal} disabled={busy}>Start my private personal list</button>
          )}
          <ErrorNote>{error}</ErrorNote>
          <p className="quick-links">
            <Link to="/invites" className="textlink">Invitations<Icons.chevron /></Link>
            <Link to="/projects" className="textlink">New organization or project<Icons.chevron /></Link>
          </p>
        </section>

        <ThemeSwitch dark={dark} onToggle={toggle} />
        <p className="quick-links">
          <Link to="/calendar" className="textlink">Calendar<Icons.chevron /></Link>
          {isAdmin && <Link to="/admin" className="textlink">App admin<Icons.chevron /></Link>}
        </p>
        <button type="button" className="textlink center muted-link" onClick={logOut}>Log out</button>
        <p className="muted-sm center-text">Logging out clears what this device saved for offline use.</p>
      </div>
      <Outlet />
    </>
  );
}
