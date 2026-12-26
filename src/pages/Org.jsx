import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { db } from '../firebase.js';
import { useAuth } from '../lib/auth.jsx';
import { useData } from '../lib/data.jsx';
import { useAction } from '../lib/errors.js';
import { ORG_ROLE, normalizeOrgRole, orgRoleLabel } from '../lib/model.js';
import { canChangeOrgRole, canEditOrg, canInvite, canPromoteToAdmin, canRemoveOrgMember } from '../lib/permissions.js';
import { promoteToAdmin, removeOrgMember, setOrgRole } from '../services/orgs.js';
import { isExpired, revokeInvite, watchOrgInvites } from '../services/invites.js';
import { InviteForm } from '../components/Invite.jsx';
import { OrgSwitcher, PageBar } from '../components/Layout.jsx';
import { ConfirmDialog, ErrorNote, Icons, InfoTip, OrgName, ProjectName, firstName } from '../components/ui.jsx';
import PersonAvatar from '../components/PersonAvatar.jsx';
import { editOrgPath } from '../components/RowActions.jsx';

const whenText = (ts) => ts?.toDate?.().toLocaleDateString([], { month: 'short', day: 'numeric' }) ?? '';

function MemberRow({ org, member }) {
  const { uid, can, projectsIn, roster } = useData();
  const [confirming, setConfirming] = useState(false);
  const [promoting, setPromoting] = useState(false);
  const { busy, error, run } = useAction();
  const isMe = member.uid === uid;
  // Owners have the full role picker; administrators may only promote a viewer.
  const mayPromote = !canChangeOrgRole(can, org.id, member) && canPromoteToAdmin(can, org.id, member);
  // Project memberships we can see are removed too; access to the rest ends with the org membership.
  const projectIds = projectsIn(org.id).filter((p) => roster(p.id).some((m) => m.uid === member.uid)).map((p) => p.id);
  return (
    <li className="plain-row member-row">
      <Link to={isMe ? '/me' : `/people/${member.uid}?org=${encodeURIComponent(org.id)}`} className="member-row-main">
        <PersonAvatar uid={member.uid} name={member.name} orgId={org.id} size={32} />
        <span className="member-row-text">
          <strong>{member.name}{isMe && ' (you)'}</strong>
          {/* The role sits beside the name; a role picker replaces it for those who may change it. */}
          {!canChangeOrgRole(can, org.id, member) && <>{' '}<span className="muted-sm nowrap">· {orgRoleLabel(member.role)}</span></>}
        </span>
      </Link>
      {(
        <span className="row-gap">
          {canChangeOrgRole(can, org.id, member) && (
            <>
              <label className="sr-only" htmlFor={`orole-${member.uid}`}>Role for {member.name}</label>
              {/* A legacy 'member' shows as Viewer; choosing a role writes 'viewer' or 'admin', never 'member'. */}
              <select id={`orole-${member.uid}`} className="field select field-sm" value={normalizeOrgRole(member.role)} disabled={busy}
                onChange={(e) => run(() => setOrgRole(db, org.id, member.uid, e.target.value))}>
                <option value="viewer">{ORG_ROLE.viewer}</option>
                <option value="admin">{ORG_ROLE.admin}</option>
              </select>
            </>
          )}
          {mayPromote && (
            <button type="button" className="textlink small" onClick={() => setPromoting(true)} aria-label={`Make ${member.name} an administrator`}>Make administrator</button>
          )}
          {!isMe && canRemoveOrgMember(can, org.id, member) && (
            <button type="button" className="textlink small danger" onClick={() => setConfirming(true)}>Remove</button>
          )}
        </span>
      )}
      {promoting && (
        <ConfirmDialog title="Make administrator?" confirmLabel="Make administrator" danger={false} onCancel={() => setPromoting(false)}
          onConfirm={() => promoteToAdmin(db, uid, org.id, member)} onDone={() => setPromoting(false)}>
          <p><strong>{member.name}</strong> will be able to create, edit and delete projects and tasks in <OrgName>{org.name}</OrgName>, and invite viewers.</p>
          <p>Only the owner can change an administrator back to viewer.</p>
        </ConfirmDialog>
      )}
      {confirming && (
        <ConfirmDialog title="Remove member?" confirmLabel="Remove member" onCancel={() => setConfirming(false)}
          onConfirm={() => removeOrgMember(db, org.id, member.uid, projectIds)}>
          <p><strong>{member.name}</strong> will be removed from <OrgName>{org.name}</OrgName> and lose access to all of its projects, tasks and comments straight away.</p>
          <p>Their comments and tasks stay. Tasks they are responsible for stay assigned until someone changes them. They can be invited again.</p>
        </ConfirmDialog>
      )}
      <ErrorNote>{error}</ErrorNote>
    </li>
  );
}

function PendingInvites({ org }) {
  const [rows, setRows] = useState(null);
  const [cancelling, setCancelling] = useState(null);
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
                <span className="muted-sm">{orgRoleLabel(i.orgRole)}{i.projectName && <> · <ProjectName>{i.projectName}</ProjectName></>} · expires {whenText(i.expiresAt)}</span>
              </span>
              <button type="button" className="textlink small danger" onClick={() => setCancelling(i)} aria-label={`Cancel the invitation for ${i.email}`}>Cancel invitation</button>
            </li>
          ))}
        </ul>
      ) : <p className="muted-sm">None.</p>}
      {pastCount > 0 && <p className="muted-sm">{pastCount} accepted, declined, cancelled or expired.</p>}
      {cancelling && (
        <ConfirmDialog title="Cancel invitation?" confirmLabel="Cancel invitation" onCancel={() => setCancelling(null)}
          onConfirm={() => revokeInvite(db, cancelling.id)}>
          <p>The invitation for <strong className="wrap">{cancelling.email}</strong> to join <OrgName>{org.name}</OrgName> will stop working. It stays in the records as cancelled.</p>
          <p>You can invite them again later.</p>
        </ConfirmDialog>
      )}
    </section>
  );
}

export default function Org() {
  const { uid, currentOrg, directory, orgRole, can, orgs } = useData();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const leave = useAction();
  const location = useLocation();
  const { hash } = location;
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
        sub={`You: ${orgRoleLabel(role)}${org.shortLabel && orgs.length < 2 ? ` · ${org.shortLabel}` : ''}`}>
        <OrgSwitcher />
        {canEditOrg(can, org) && (
          <Link to={editOrgPath(org.id)} state={{ backgroundLocation: location }} className="icon-btn" aria-label={`Edit organization ${org.name}`}>
            <Icons.edit width="22" height="22" />
          </Link>
        )}
      </PageBar>
      <div className="page-body page-tight">
        <section aria-labelledby="h-org-members" className="today-section">
          <div className="sec-head">
            <InfoTip label="Who sees what in this organization"
              text={`Everyone here sees each other's names and contact details, and every project and task in ${org.name}. Owners and administrators create and edit; viewers read and comment.`}>
              {(button) => <h2 id="h-org-members" className="section-title">Members<span className="count">{members.length}</span>{button}</h2>}
            </InfoTip>
            {mayInvite && !inviting && (
              <button type="button" className="pill pill-sm pill-plain" onClick={() => setInviting(true)}><Icons.plus width="18" height="18" />Invite member</button>
            )}
          </div>
          {mayInvite && inviting && <InviteForm org={org} onCancel={() => setInviting(false)} />}
          <ul className="row-list">{members.map((m) => <MemberRow key={m.uid} org={org} member={m} />)}</ul>
        </section>

        {mayInvite && <PendingInvites org={org} />}

        {role !== 'owner' && (
          <>
            <button type="button" className="textlink muted-link" onClick={() => setLeaving(true)}>Leave this organization</button>
            {leaving && (
              <ConfirmDialog title="Leave organization?" confirmLabel="Leave organization" onCancel={() => setLeaving(false)}
                onConfirm={() => removeOrgMember(db, org.id, uid, [])} onDone={() => navigate('/')}>
                <p>You will leave <OrgName>{org.name}</OrgName> and lose access to all of its projects, tasks and comments.</p>
                <p>What you wrote stays. To come back, an owner or administrator has to invite you again.</p>
              </ConfirmDialog>
            )}
          </>
        )}
        <ErrorNote>{leave.error}</ErrorNote>
      </div>
    </>
  );
}
