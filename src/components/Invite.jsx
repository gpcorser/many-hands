// Inviting a member: the form (used on an organization's page) and InvitePanel, which adds an organization
// picker so Projects and Me can open the real form directly, and AddMemberHere (the Members screen's
// "+ Member" beside each organization), which opens it for that organization. Invitations only ever go into a shared
// organization where the signed-in person is an owner or administrator (canInvite, and the rules agree);
// never into a Personal workspace, and no account is created for anyone.
import { useId, useState } from 'react';
import { db } from '../firebase.js';
import { useAuth } from '../lib/auth.jsx';
import { useData } from '../lib/data.jsx';
import { useAction } from '../lib/errors.js';
import { INVITE_DAYS, ORG_ROLE, looksLikeEmail, normalizeEmail, orgFullName } from '../lib/model.js';
import { canInvite, canInviteAdmins } from '../lib/permissions.js';
import { createInvite } from '../services/invites.js';
import { ErrorNote, Icons, InfoTip, Modal, OrgName } from './ui.jsx';

// Optional: the app's Messages screen, where the invitation shows after signing in.
const appLink = () => `${window.location.origin}${window.location.pathname}#/messages`;

// An invitation names the organization and a role: Viewer, or Administrator (owners only). Project roles no
// longer grant anything (ADR-018), so new invitations name no project.
export function InviteForm({ org, onCancel, bare = false }) {
  const { member } = useAuth();
  const { uid, can } = useData();
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('viewer');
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
      await createInvite(db, { uid, name: member.name }, { org, email: address, orgRole: role });
      setMade({ email: address, role });
      setEmail('');
    });
  };

  return (
    <form className={bare ? 'stack-sm' : 'inline-create'} onSubmit={submit} aria-label="Invite member">
      <div className="lbl">
        <span className="lbl-row">
          <label htmlFor={`invite-email-${org.id}`}>Member email</label>
          <InfoTip label="How invitations work"
            text="The invitation appears in the recipient's Messages when they sign in with this exact address and confirm it. Many Hands doesn't send email, and no link is needed. It works once." />
        </span>
        <input id={`invite-email-${org.id}`} className="field" type="email" required autoComplete="off" value={email}
          onChange={(e) => setEmail(e.target.value)} placeholder="name@example.com" />
      </div>
      {canInviteAdmins(can, org) && (
        <div className="lbl">
          <span className="lbl-row">
            <label htmlFor={`invite-role-${org.id}`}>Role</label>
            <InfoTip label="About roles" text="Viewers see everything in the organization and can comment. Administrators can also create and edit projects and tasks." />
          </span>
          <select id={`invite-role-${org.id}`} className="field select" value={role} onChange={(e) => setRole(e.target.value)}>
            <option value="viewer">{ORG_ROLE.viewer}</option>
            <option value="admin">{ORG_ROLE.admin}</option>
          </select>
        </div>
      )}
      <ErrorNote>{error}</ErrorNote>
      <div className="row-gap">
        <button type="submit" className="pill pill-sm" disabled={busy || !email.trim()}>{busy ? 'Creating…' : 'Create invitation'}</button>
        {onCancel && <button type="button" className="textlink" onClick={onCancel}>Cancel</button>}
      </div>
      {made && (
        <div role="status" className="note-box stack-sm">
          <p><strong>Invitation created for {made.email} to join <OrgName>{org.name}</OrgName> as {ORG_ROLE[made.role].toLowerCase()}.</strong> Valid once, for {INVITE_DAYS} days.</p>
          <p>It will appear in their Messages when they sign in to Many Hands using {made.email} and confirm that address. No email is sent and nothing else is needed.</p>
          <details className="more-details">
            <summary className="textlink">Optional: copy a link to the app</summary>
            <div className="stack-sm more-details-body">
              <p className="muted-sm">Only if you'd like to point them to Many Hands yourself. The invitation works without it.</p>
              <input className="field field-sm copy-field" readOnly value={appLink()} aria-label="App link to copy" onFocus={(e) => e.target.select()} />
              <CopyButton text={appLink()} />
            </div>
          </details>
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


/** The organizations this person may invite into. */
export const invitableOrgs = (orgs, can) => orgs.filter((o) => canInvite(can, o));

/**
 * Invite member, opened in place: pick the organization (only those this person may invite into), then the
 * same form as on the organization's page. With none, a short permission note instead of a form.
 */
export function InvitePanel({ onCancel, defaultOrgId }) {
  const { orgs, can } = useData();
  const allowed = invitableOrgs(orgs, can);
  const [orgId, setOrgId] = useState(() => (allowed.some((o) => o.id === defaultOrgId) ? defaultOrgId : allowed[0]?.id || ''));
  const id = useId();
  const org = allowed.find((o) => o.id === orgId);
  if (!allowed.length) {
    return (
      <div className="inline-create" role="note" aria-label="Invite member">
        <div className="form-title">Invite member</div>
        <p className="muted-sm">Only owners and administrators can invite members, and you aren't one in any of your organizations. Ask one of them to send the invitation.</p>
        {onCancel && <button type="button" className="textlink" onClick={onCancel}>Close</button>}
      </div>
    );
  }
  return (
    <div className="inline-create invite-panel">
      <div className="form-title">Invite member</div>
      {allowed.length > 1 ? (
        <div className="lbl">
          <label htmlFor={`${id}-org`}>Organization</label>
          <select id={`${id}-org`} className="field select ent-org" value={orgId} onChange={(e) => setOrgId(e.target.value)}>
            {allowed.map((o) => <option key={o.id} value={o.id}>{orgFullName(o)}</option>)}
          </select>
        </div>
      ) : (
        <p className="muted-sm">To <OrgName>{org.name}</OrgName></p>
      )}
      <InviteForm key={org.id} org={org} onCancel={onCancel} bare />
    </div>
  );
}

/**
 * "+ Member" beside one organization on the Members screen: the same invitation form, with that organization
 * already chosen (no picker). Only for people who may invite into it (canInvite; the rules agree).
 */
export function AddMemberHere({ org }) {
  const { can } = useData();
  const [open, setOpen] = useState(false);
  if (!canInvite(can, org)) return null;
  const close = () => setOpen(false);
  return (
    <>
      <button type="button" className="create-btn create-member" aria-label={`Add member to ${orgFullName(org)}`} onClick={() => setOpen(true)}>
        <Icons.plus width="16" height="16" /><span>Member</span>
      </button>
      {open && (
        <Modal title="Invite member" onClose={close}>
          <div className="modal-note">
            <p className="muted-sm invite-to">To <OrgName>{orgFullName(org)}</OrgName></p>
            <InviteForm org={org} onCancel={close} bare />
          </div>
        </Modal>
      )}
    </>
  );
}
