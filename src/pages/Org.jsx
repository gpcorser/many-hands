import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { db } from '../firebase.js';
import { useAuth } from '../lib/auth.jsx';
import { useData } from '../lib/data.jsx';
import { useAction } from '../lib/errors.js';
import { ORG_ROLE, shortLabelProblem } from '../lib/model.js';
import { canChangeOrgRole, canEditOrg, canInvite, canRemoveOrgMember } from '../lib/permissions.js';
import { removeOrgMember, setOrgRole, updateOrganization } from '../services/orgs.js';
import { isExpired, revokeInvite, watchOrgInvites } from '../services/invites.js';
import { InviteForm } from '../components/Invite.jsx';
import { OrgSwitcher, PageBar } from '../components/Layout.jsx';
import { Avatar, ConfirmRow, ErrorNote, Icons, InfoTip, OrgName, ProjectName, firstName } from '../components/ui.jsx';
import PersonAvatar from '../components/PersonAvatar.jsx';
import { OrgFields } from './Projects.jsx';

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
        <PersonAvatar uid={member.uid} name={member.name} orgId={org.id} size={32} />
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
      {pastCount > 0 && <p className="muted-sm">{pastCount} accepted, declined, cancelled or expired.</p>}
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
        <PageBar title="Organization" back={{ to: '/projects', label: 'All Tasks' }}><OrgSwitcher /></PageBar>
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
      <PageBar title={org.name} titleClass="ent-org" back={{ to: '/projects', label: 'All Tasks' }}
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
