import { useState } from 'react';
import { Link, Outlet, useNavigate } from 'react-router-dom';
import { db } from '../firebase.js';
import { useAuth } from '../lib/auth.jsx';
import { useData } from '../lib/data.jsx';
import { useAction } from '../lib/errors.js';
import { orgRoleLabel, personalOrgId, personalTasksProjectId } from '../lib/model.js';
import { displayPhone, phoneDigits } from '../lib/phone.js';
import { ensurePersonalTasks } from '../services/projects.js';
import { PageBar } from '../components/Layout.jsx';
import { Avatar, ErrorNote, Icons, InfoTip, Switch, ThemeSwitch } from '../components/ui.jsx';
import PersonAvatar from '../components/PersonAvatar.jsx';
import { useDisplay } from '../lib/display.jsx';
import { NewOrgForm, NewProjectForm } from './Projects.jsx';
import { InvitePanel } from '../components/Invite.jsx';
import { useTheme } from '../lib/theme.jsx';

export default function Me() {
  const { user, member, card, isAdmin, emailVerified, logOut } = useAuth();
  const { dark, toggle } = useTheme();
  const { orgs, projects, orgById, projectById, setCurrentOrgId, currentOrg } = useData();
  const { tight, setTight } = useDisplay();
  const [panel, setPanel] = useState(null); // 'org' | 'project' | 'invite' | null
  const toggleAction = (name) => setPanel((p) => (p === name ? null : name));
  const navigate = useNavigate();
  const { busy, error, run } = useAction();
  // The Personal list: the private workspace's default project (or, for older accounts, any of its projects).
  const personalId = personalOrgId(user.uid);
  const personalList = projectById.get(personalTasksProjectId(user.uid)) || projects.find((p) => p.orgId === personalId && !p.archived);
  const email = typeof member.email === 'string' ? member.email.trim() : user.email;
  const hasPhone = phoneDigits(member.phone).length === 10;

  const openOrg = (org) => {
    setCurrentOrgId(org.id);
    navigate(org.kind === 'personal' ? '/projects' : '/org');
  };
  // The same creation as the getting-started screen: fixed ids, so a second tap or device never makes another.
  const startPersonal = () => run(async () => {
    const { orgId, projectId } = await ensurePersonalTasks(db, user.uid, card, {
      org: orgById.has(personalId), project: projectById.has(personalTasksProjectId(user.uid)),
    });
    setCurrentOrgId(orgId);
    navigate(`/projects/${projectId}`);
  });

  return (
    <>
      <PageBar title="Me" />
      <div className="page-body page-tight">
        {/* One compact summary: small avatar, name, Edit, then email and phone. */}
        <section className="profile-card" aria-label="Your profile">
          <div className="profile-head">
            <PersonAvatar uid={user.uid} name={member.name} size={40} />
            <strong className="profile-name">{member.name}</strong>
            <Link to="/me/edit" className="pill pill-sm pill-plain" aria-label="Edit profile">Edit</Link>
          </div>
          <dl className="kv">
            <div><dt>Email</dt><dd>{email ? <a href={`mailto:${email}`}>{email}</a> : <span className="muted">Not provided</span>}</dd></div>
            <div><dt>Phone</dt><dd>{hasPhone ? displayPhone(member.phone) : <span className="muted">{member.phone || 'Not provided'}</span>}</dd></div>
          </dl>
          {!emailVerified && (
            <p className="muted-sm">Email not confirmed yet; invitations need it. <Link to="/invites">Confirm it</Link></p>
          )}
        </section>

        <section aria-labelledby="h-orgs" className="today-section">
          <h2 id="h-orgs" className="section-title">Organizations{orgs.length > 0 && <span className="count">{orgs.length}</span>}</h2>
          {orgs.length ? (
            <ul className="row-list">
              {orgs.map((o) => (
                <li key={o.id}>
                  <button type="button" className="list-row" onClick={() => openOrg(o)}>
                    <span className="list-row-main ent-org">{o.kind === 'personal' ? 'Personal' : o.name}</span>
                    <span className="list-row-side">{o.kind === 'personal' ? 'Only you' : orgRoleLabel(o.role)}</span>
                    <Icons.chevron />
                  </button>
                </li>
              ))}
            </ul>
          ) : <p className="muted">None yet.</p>}
          <div className="row-gap personal-list">
            {personalList ? (
              <Link to={`/projects/${personalList.id}`} className="pill pill-sm pill-plain" onClick={() => setCurrentOrgId(personalId)}>Open Personal list</Link>
            ) : (
              <button type="button" className="pill pill-sm pill-plain" onClick={startPersonal} disabled={busy}><Icons.plus width="18" height="18" />{busy ? 'Creating…' : 'Create Personal list'}</button>
            )}
            <InfoTip label="About the Personal list" text="A private list only you can see. Nobody else, not even organization owners, can open it." />
          </div>
          <ErrorNote>{error}</ErrorNote>
          {/* Each action opens its real form right here. */}
          <div className="me-actions" role="group" aria-label="Create and invite">
            <button type="button" className="pill pill-sm pill-plain" aria-expanded={panel === 'org'} onClick={() => toggleAction('org')}><Icons.plus width="18" height="18" />New organization</button>
            <button type="button" className="pill pill-sm pill-plain" aria-expanded={panel === 'project'} onClick={() => toggleAction('project')}><Icons.plus width="18" height="18" />New project</button>
            <button type="button" className="pill pill-sm pill-plain" aria-expanded={panel === 'invite'} onClick={() => toggleAction('invite')}><Icons.plus width="18" height="18" />Invite members</button>
          </div>
          {panel === 'org' && <NewOrgForm onDone={() => setPanel(null)} onCancel={() => setPanel(null)} />}
          {panel === 'project' && (orgs.length
            ? <NewProjectForm orgs={orgs} defaultOrgId={currentOrg?.id} onCancel={() => setPanel(null)} />
            : <p className="muted-sm">Start an organization or your private list first; projects live in one.</p>)}
          {panel === 'invite' && <InvitePanel defaultOrgId={currentOrg?.id} onCancel={() => setPanel(null)} />}
          <ul className="row-list">
            <li><Link to="/invites" className="list-row"><span className="list-row-main">Invitations</span><Icons.chevron /></Link></li>
            <li className="phone-only"><Link to="/calendar" state={{ fromLabel: 'Me' }} className="list-row"><span className="list-row-main">Calendar</span><Icons.chevron /></Link></li>
            {isAdmin && <li><Link to="/admin" className="list-row"><span className="list-row-main">App admin</span><Icons.chevron /></Link></li>}
          </ul>
        </section>

        <div className="appearance" role="group" aria-label="Appearance">
          <ThemeSwitch dark={dark} onToggle={toggle} />
          <Switch label="Tight display" on={tight} onToggle={() => setTight(!tight)} />
          <p className="muted-sm appearance-note">Tight display makes lists more compact. Saved for this account on this device.</p>
        </div>
        <div className="logout-row">
          <button type="button" className="textlink muted-link" onClick={logOut}>Log out</button>
          <InfoTip label="About logging out" text="Logging out clears what this device saved for offline use." />
        </div>
      </div>
      <Outlet />
    </>
  );
}
