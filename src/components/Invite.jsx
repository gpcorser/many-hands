// Inviting a member: the form (used on an organization's page) and InvitePanel, which adds an organization
// picker so People, Projects and Me can open the real form directly. Invitations only ever go into a shared
// organization where the signed-in person is an owner or administrator (canInvite, and the rules agree);
// never into a Personal workspace, and no account is created for anyone.
import { useId, useState } from 'react';
import { db } from '../firebase.js';
import { useAuth } from '../lib/auth.jsx';
import { useData } from '../lib/data.jsx';
import { useAction } from '../lib/errors.js';
import { INVITE_DAYS, ORG_ROLE, PROJECT_ROLE, looksLikeEmail, normalizeEmail, orgFullName } from '../lib/model.js';
import { canInvite } from '../lib/permissions.js';
import { createInvite } from '../services/invites.js';
import { ErrorNote, InfoTip, OrgName, ProjectName } from './ui.jsx';

// Optional: the app's Messages screen, where the invitation shows after signing in.
const appLink = () => `${window.location.origin}${window.location.pathname}#/messages`;

export function InviteForm({ org, presetProjectId, onCancel, bare = false }) {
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
          <p><strong>Invitation created for {made.email} to join <OrgName>{org.name}</OrgName>{made.project && <>, project <ProjectName>{made.project}</ProjectName></>}.</strong> Valid once, for {INVITE_DAYS} days.</p>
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
