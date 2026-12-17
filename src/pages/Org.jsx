import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { db } from '../firebase.js';
import { useAuth } from '../lib/auth.jsx';
import { useData } from '../lib/data.jsx';
import { useAction } from '../lib/errors.js';
import { INVITE_DAYS, ORG_ROLE, PROJECT_ROLE, looksLikeEmail, normalizeEmail } from '../lib/model.js';
import { canChangeOrgRole, canInvite, canRemoveOrgMember, isOrgAdminRole } from '../lib/permissions.js';
import { removeOrgMember, renameOrganization, setOrgRole } from '../services/orgs.js';
import { createInvite, isExpired, revokeInvite, watchOrgInvites } from '../services/invites.js';
import { OrgSwitcher, PageHead, TopBar } from '../components/Layout.jsx';
import { Avatar, ConfirmRow, ErrorNote, Icons } from '../components/ui.jsx';

const appLink = () => `${window.location.origin}${window.location.pathname}#/invites`;
const whenText = (ts) => ts?.toDate?.().toLocaleDateString([], { month: 'short', day: 'numeric' }) ?? '';

function MemberRow({ org, member }) {
  const { uid, can, projectsIn, roster } = useData();
  const [confirming, setConfirming] = useState(false);
  const { busy, error, run } = useAction();
  const isMe = member.uid === uid;
  // Project memberships we can see are removed too; access to the rest ends with the org membership.
  const projectIds = projectsIn(org.id).filter((p) => roster(p.id).some((m) => m.uid === member.uid)).map((p) => p.id);
  return (
    <li className="plain-row member-row">
      <Link to={isMe ? '/me' : `/people/${member.uid}`} className="member-row-main">
        <Avatar id={member.uid} name={member.name} size={36} />
        <span className="stack-xs">
          <strong>{member.name}{isMe && ' (you)'}</strong>
          <span className="muted-sm">{ORG_ROLE[member.role]}</span>
        </span>
      </Link>
      {!confirming && (
        <span className="row-gap">
          {canChangeOrgRole(can, org.id, member) && (
            <>
              <label className="sr-only" htmlFor={`orole-${member.uid}`}>Role for {member.name}</label>
              <select id={`orole-${member.uid}`} className="field select field-sm" value={member.role} disabled={busy}
                onChange={(e) => run(() => setOrgRole(db, org.id, member.uid, e.target.value))}>
                <option value="member">{ORG_ROLE.member}</option>
                <option value="admin">{ORG_ROLE.admin}</option>
              </select>
            </>
          )}
          {!isMe && canRemoveOrgMember(can, org.id, member) && (
            <button type="button" className="textlink small danger" onClick={() => setConfirming(true)}>Remove</button>
          )}
        </span>
      )}
      {confirming && (
        <ConfirmRow
          question={`Remove ${member.name} from ${org.name}? They lose access to every project in it straight away.`}
          confirmLabel="Remove" cancelLabel="Cancel" busy={busy}
          onConfirm={() => run(() => removeOrgMember(db, org.id, member.uid, projectIds))}
          onCancel={() => setConfirming(false)}
        />
      )}
      <ErrorNote>{error}</ErrorNote>
    </li>
  );
}

function InviteForm({ org, presetProjectId }) {
  const { member } = useAuth();
  const { uid, orgRole, allProjectsIn } = useData();
  const projects = allProjectsIn(org.id).filter((p) => p.status !== 'archived');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('member');
  const [projectId, setProjectId] = useState(presetProjectId || '');
  const [projectRole, setProjectRole] = useState('contributor');
  const [made, setMade] = useState(null);
  const { busy, error, setError, run } = useAction();

  const submit = (e) => {
    e.preventDefault();
    const address = normalizeEmail(email);
    if (!looksLikeEmail(address)) {
      setError("That doesn't look like an email address.");
      return;
    }
    run(async () => {
      const project = projects.find((p) => p.id === projectId) || null;
      await createInvite(db, { uid, name: member.name }, { org, project, email: address, orgRole: role, projectRole });
      setMade({ email: address, project: project?.name });
      setEmail('');
    });
  };

  return (
    <form className="inline-create" onSubmit={submit} aria-label="Invite someone">
      <label className="lbl">Their email
        <input className="field" type="email" required autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@example.com" />
        <span className="hint">They must sign in with this exact email and confirm it before they can join.</span>
      </label>
      {orgRole(org.id) === 'owner' && (
        <label className="lbl">Role in {org.name}
          <select className="field select" value={role} onChange={(e) => setRole(e.target.value)}>
            <option value="member">{ORG_ROLE.member}</option>
            <option value="admin">{ORG_ROLE.admin}</option>
          </select>
        </label>
      )}
      <label className="lbl">Add them to a project (optional)
        <select className="field select" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
          <option value="">No project yet</option>
          {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </label>
      {projectId && (
        <label className="lbl">As
          <select className="field select" value={projectRole} onChange={(e) => setProjectRole(e.target.value)}>
            {Object.entries(PROJECT_ROLE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
      )}
      <ErrorNote>{error}</ErrorNote>
      <button type="submit" className="pill" disabled={busy || !email.trim()}>{busy ? 'Creating…' : 'Create invitation'}</button>
      {made && (
        <div role="status" className="note-box">
          <strong>Invitation ready for {made.email}.</strong> It works for {INVITE_DAYS} days, once.
          Many Hands doesn't send email, so send them this link yourself and tell them to sign in with that address:
          <input className="field field-sm copy-field" readOnly value={appLink()} aria-label="Link to send" onFocus={(e) => e.target.select()} />
        </div>
      )}
    </form>
  );
}

function Invites({ org }) {
  const [rows, setRows] = useState(null);
  const { busy, error, run } = useAction();
  useEffect(() => watchOrgInvites(db, org.id, setRows, () => setRows([])), [org.id]);
  if (!rows) return <p className="muted">Loading invitations…</p>;
  const pending = rows.filter((i) => i.status === 'pending' && !isExpired(i));
  const pastCount = rows.length - pending.length;
  return (
    <div className="stack-md">
      {pending.length ? (
        <ul className="plain-list">
          {pending.map((i) => (
            <li key={i.id} className="plain-row">
              <span className="stack-xs">
                <strong className="wrap">{i.email}</strong>
                <span className="muted-sm">{ORG_ROLE[i.orgRole]}{i.projectName ? ` · ${i.projectName}` : ''} · expires {whenText(i.expiresAt)}</span>
              </span>
              <button type="button" className="textlink small danger" disabled={busy} onClick={() => run(() => revokeInvite(db, i.id))}>Cancel</button>
            </li>
          ))}
        </ul>
      ) : <p className="muted-sm">No pending invitations.</p>}
      {pastCount > 0 && <p className="muted-sm">{pastCount} accepted, cancelled or expired.</p>}
      <ErrorNote>{error}</ErrorNote>
    </div>
  );
}

export default function Org() {
  const { uid, currentOrg, directory, orgRole, can } = useData();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const rename = useAction();
  const leave = useAction();
  const [leaving, setLeaving] = useState(false);

  if (!currentOrg || currentOrg.kind !== 'org') {
    return (
      <>
        <TopBar>Organization</TopBar>
        <PageHead title="No organization selected.">
          <OrgSwitcher />
          <p className="muted">Your personal workspace has no members or invitations: it's only ever yours.</p>
          <Link to="/projects" className="textlink">Back to projects<Icons.chevron /></Link>
        </PageHead>
      </>
    );
  }

  const org = currentOrg;
  const role = orgRole(org.id);
  const admin = isOrgAdminRole(role);
  const members = directory(org.id);

  return (
    <>
      <TopBar><Link to="/projects" className="topbar-back">‹ Projects</Link><span className="topbar-title">{org.name}</span></TopBar>
      <PageHead eyebrow={`You are: ${ORG_ROLE[role]}`} title={org.name}>
        <OrgSwitcher />
      </PageHead>
      <div className="page-body">
        <section aria-labelledby="h-org-members" className="today-section">
          <h2 id="h-org-members" className="section-title">Members<span className="count">{members.length}</span></h2>
          <p className="muted-sm section-note">Members see each other's names and contact details. They only see a project's tasks once they're added to that project.</p>
          <ul className="plain-list">{members.map((m) => <MemberRow key={m.uid} org={org} member={m} />)}</ul>
        </section>

        {canInvite(can, org) && (
          <section aria-labelledby="h-invite" className="today-section">
            <h2 id="h-invite" className="section-title">Invite someone</h2>
            <InviteForm org={org} presetProjectId={params.get('invite')} />
            <h3 className="field-label">Invitations</h3>
            <Invites org={org} />
          </section>
        )}

        {admin && (
          <details className="more-details">
            <summary className="textlink">Rename organization</summary>
            <form className="stack-md more-details-body" onSubmit={(e) => { e.preventDefault(); rename.run(() => renameOrganization(db, org.id, name || org.name)); }}>
              <label className="lbl">Name
                <input className="field" maxLength={80} placeholder={org.name} value={name} onChange={(e) => setName(e.target.value)} />
              </label>
              <ErrorNote>{rename.error}</ErrorNote>
              <button type="submit" className="pill" disabled={rename.busy || !name.trim()}>Save name</button>
            </form>
          </details>
        )}

        {role !== 'owner' && (
          leaving ? (
            <ConfirmRow question={`Leave ${org.name}? You'll lose access to all of its projects.`} confirmLabel="Leave" cancelLabel="Stay" busy={leave.busy}
              onConfirm={() => leave.run(async () => { await removeOrgMember(db, org.id, uid, []); navigate('/'); })} onCancel={() => setLeaving(false)} />
          ) : (
            <button type="button" className="textlink muted-link" onClick={() => setLeaving(true)}>Leave this organization</button>
          )
        )}
        <ErrorNote>{leave.error}</ErrorNote>
      </div>
    </>
  );
}
