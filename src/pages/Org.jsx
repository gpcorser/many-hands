import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { db } from '../firebase.js';
import { useAuth } from '../lib/auth.jsx';
import { useData } from '../lib/data.jsx';
import { useAction } from '../lib/errors.js';
import { INVITE_DAYS, ORG_ROLE, PROJECT_ROLE, looksLikeEmail, normalizeEmail, shortLabelProblem } from '../lib/model.js';
import { canChangeOrgRole, canEditOrg, canInvite, canRemoveOrgMember } from '../lib/permissions.js';
import { removeOrgMember, setOrgRole, updateOrganization } from '../services/orgs.js';
import { createInvite, isExpired, revokeInvite, watchOrgInvites } from '../services/invites.js';
import { OrgSwitcher, PageBar } from '../components/Layout.jsx';
import { Avatar, ConfirmRow, ErrorNote, Icons, InfoTip, OrgName, ProjectName, firstName } from '../components/ui.jsx';
import { OrgFields } from './Projects.jsx';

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
      <Link to={isMe ? '/me' : `/people/${member.uid}?org=${encodeURIComponent(org.id)}`} className="member-row-main">
        <Avatar id={member.uid} name={member.name} size={32} />
        <span className="member-row-text">
          <strong>{member.name}{isMe && ' (you)'}</strong>
          {/* The role sits beside the name; a role picker replaces it for those who may change it. */}
          {!canChangeOrgRole(can, org.id, member) && <>{' '}<span className="muted-sm nowrap">· {ORG_ROLE[member.role]}</span></>}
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
          question={`Remove ${member.name} from ${org.name}? ${firstName(member.name)} loses access to every project in it straight away.`}
          confirmLabel="Remove" cancelLabel="Cancel" busy={busy}
          onConfirm={() => run(() => removeOrgMember(db, org.id, member.uid, projectIds))}
          onCancel={() => setConfirming(false)}
        />
      )}
      <ErrorNote>{error}</ErrorNote>
    </li>
  );
}

function InviteForm({ org, presetProjectId, onCancel }) {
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
    <form className="inline-create" onSubmit={submit} aria-label="Invite member">
      <div className="lbl">
        <span className="lbl-row">
          <label htmlFor={`invite-email-${org.id}`}>Member email</label>
          <InfoTip label="How invitations work"
            text="Many Hands doesn't send email. Creating an invitation gives you a link to send yourself. It works once, only for someone who signs in with this exact address and confirms it." />
        </span>
        <input id={`invite-email-${org.id}`} className="field" type="email" required autoComplete="off" value={email}
          onChange={(e) => setEmail(e.target.value)} placeholder="name@example.com" />
      </div>
      {orgRole(org.id) === 'owner' && (
        <label className="lbl"><span>Role in <OrgName>{org.name}</OrgName></span>
          <select className="field select" value={role} onChange={(e) => setRole(e.target.value)}>
            <option value="member">{ORG_ROLE.member}</option>
            <option value="admin">{ORG_ROLE.admin}</option>
          </select>
        </label>
      )}
      <label className="lbl">Project (optional)
        <select className="field select ent-project" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
          <option value="">No project yet</option>
          {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </label>
      {projectId && (
        <label className="lbl">Project role
          <select className="field select" value={projectRole} onChange={(e) => setProjectRole(e.target.value)}>
            {Object.entries(PROJECT_ROLE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
      )}
      <ErrorNote>{error}</ErrorNote>
      <div className="row-gap">
        <button type="submit" className="pill pill-sm" disabled={busy || !email.trim()}>{busy ? 'Creating…' : 'Create invitation'}</button>
        {onCancel && <button type="button" className="textlink" onClick={onCancel}>Cancel</button>}
      </div>
      {made && (
        <div role="status" className="note-box stack-sm">
          <p><strong>Invitation created for {made.email} to join <OrgName>{org.name}</OrgName>{made.project && <>, project <ProjectName>{made.project}</ProjectName></>}. Nothing has been sent.</strong> Valid once, for {INVITE_DAYS} days.</p>
          <p>Send this link yourself. The recipient signs in with {made.email} and confirms it:</p>
          <input className="field field-sm copy-field" readOnly value={appLink()} aria-label="Invitation link to copy" onFocus={(e) => e.target.select()} />
          <CopyButton text={appLink()} />
        </div>
      )}
    </form>
  );
}

function CopyButton({ text }) {
  const [state, setState] = useState('');
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setState('Link copied.');
    } catch {
      setState('Copying was blocked. Select the link above and copy it.');
    }
  };
  return (
    <span className="row-gap">
      <button type="button" className="pill pill-sm pill-plain" onClick={copy}>Copy link</button>
      <span aria-live="polite" className="muted-sm">{state}</span>
    </span>
  );
}

// Name and short label. Owners and administrators only (the rules agree).
function OrgSettings({ org }) {
  const [name, setName] = useState(org.name);
  const [label, setLabel] = useState(org.shortLabel || '');
  const [saved, setSaved] = useState(false);
  const { busy, error, run } = useAction();
  const bad = Boolean(shortLabelProblem(label));
  return (
    <details className="more-details">
      <summary className="textlink">Organization name and short label</summary>
      <form className="stack-sm more-details-body" aria-label="Organization name and short label" onSubmit={(e) => {
        e.preventDefault();
        if (bad) return;
        setSaved(false);
        run(async () => {
          await updateOrganization(db, org.id, { name, shortLabel: label });
          setSaved(true);
        });
      }}>
        <OrgFields name={name} setName={setName} label={label} setLabel={setLabel} idPrefix="org-settings" />
        <ErrorNote>{error}</ErrorNote>
        {saved && <div role="status" className="saved-note">Saved.</div>}
        <button type="submit" className="pill pill-sm" disabled={busy || !name.trim() || bad}>{busy ? 'Saving…' : 'Save'}</button>
      </form>
    </details>
  );
}

function PendingInvites({ org }) {
  const [rows, setRows] = useState(null);
  const { busy, error, run } = useAction();
  useEffect(() => watchOrgInvites(db, org.id, setRows, () => setRows([])), [org.id]);
  const pending = (rows || []).filter((i) => i.status === 'pending' && !isExpired(i));
  const pastCount = (rows || []).length - pending.length;
  return (
    <section aria-labelledby="h-pending" className="today-section">
      <h2 id="h-pending" className="section-title">Pending invitations{rows && <span className="count">{pending.length}</span>}</h2>
      {!rows ? <p className="muted-sm">Loading invitations…</p> : pending.length ? (
        <ul className="plain-list">
          {pending.map((i) => (
            <li key={i.id} className="plain-row">
              <span className="stack-xs">
                <strong className="wrap">{i.email}</strong>
                <span className="muted-sm">{ORG_ROLE[i.orgRole]}{i.projectName && <> · <ProjectName>{i.projectName}</ProjectName></>} · expires {whenText(i.expiresAt)}</span>
              </span>
              <button type="button" className="textlink small danger" disabled={busy} onClick={() => run(() => revokeInvite(db, i.id))}>Cancel</button>
            </li>
          ))}
        </ul>
      ) : <p className="muted-sm">None.</p>}
      {pastCount > 0 && <p className="muted-sm">{pastCount} accepted, cancelled or expired.</p>}
      <ErrorNote>{error}</ErrorNote>
    </section>
  );
}

export default function Org() {
  const { uid, currentOrg, directory, orgRole, can, orgs } = useData();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const leave = useAction();
  const { hash } = useLocation();
  // "Invite member" on Projects (#invite) or a project page (?invite=projectId) opens the form.
  const [inviting, setInviting] = useState(hash === '#invite' || params.has('invite'));
  useEffect(() => {
    if (hash === '#invite') { setInviting(true); document.getElementById('h-org-members')?.scrollIntoView({ block: 'start' }); }
  }, [hash, currentOrg?.id]);
  const [leaving, setLeaving] = useState(false);

  if (!currentOrg || currentOrg.kind !== 'org') {
    return (
      <>
        <PageBar title="Organization" back={{ to: '/projects', label: 'Projects' }}><OrgSwitcher /></PageBar>
        <div className="page-body page-tight">
          <p className="muted">Your personal workspace has no members or invitations: it's only ever yours.</p>
        </div>
      </>
    );
  }

  const org = currentOrg;
  const role = orgRole(org.id);
  const members = directory(org.id);
  const mayInvite = canInvite(can, org);

  return (
    <>
      {/* The name appears once, in the bar. The switcher shows only the short label. */}
      <PageBar title={org.name} titleClass="ent-org" back={{ to: '/projects', label: 'Projects' }}
        sub={`You: ${ORG_ROLE[role]}${org.shortLabel && orgs.length < 2 ? ` · ${org.shortLabel}` : ''}`}>
        <OrgSwitcher />
      </PageBar>
      <div className="page-body page-tight">
        <section aria-labelledby="h-org-members" className="today-section">
          <div className="sec-head">
            <InfoTip label="Who sees what in this organization"
              text={`Members see each other's names and contact details, and every project and task in ${org.name}. Adding, taking and changing tasks needs a place on the project.`}>
              {(button) => <h2 id="h-org-members" className="section-title">Members<span className="count">{members.length}</span>{button}</h2>}
            </InfoTip>
            {mayInvite && !inviting && (
              <button type="button" className="pill pill-sm pill-plain" onClick={() => setInviting(true)}><Icons.plus width="18" height="18" />Invite member</button>
            )}
          </div>
          {mayInvite && inviting && <InviteForm org={org} presetProjectId={params.get('invite')} onCancel={() => setInviting(false)} />}
          <ul className="row-list">{members.map((m) => <MemberRow key={m.uid} org={org} member={m} />)}</ul>
        </section>

        {mayInvite && <PendingInvites org={org} />}

        {canEditOrg(can, org) && <OrgSettings key={org.id} org={org} />}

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
