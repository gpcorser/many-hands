// One invitation, as the invitee sees it: in Messages (marked "Invitation", so it never looks like an ordinary
// conversation) and on the Invitations page. Accepting reuses acceptInvite, which grants exactly the role
// the invitation names; the rules re-check everything. Declining closes it for good.
import { useNavigate } from 'react-router-dom';
import { db } from '../firebase.js';
import { useAuth } from '../lib/auth.jsx';
import { useData } from '../lib/data.jsx';
import { useAction } from '../lib/errors.js';
import { ORG_ROLE, PROJECT_ROLE } from '../lib/model.js';
import { inviteExpired } from '../lib/invitations.js';
import { acceptInvite, declineInvite, duplicatesOf } from '../services/invites.js';
import { ErrorNote, formatWhen } from './ui.jsx';

export default function InvitationCard({ invite, as = 'li', className = 'choice choice-tight', onDeclined }) {
  const { user, card } = useAuth();
  const { orgById, projectRole, inviteRows, setCurrentOrgId } = useData();
  const navigate = useNavigate();
  const { busy, error, run } = useAction();
  const expired = inviteExpired(invite);
  const Tag = as;

  const accept = () => run(async () => {
    // "Already" means a real membership (not just being able to see a project), so only missing ones are made.
    const already = { org: orgById.has(invite.orgId), project: Boolean(invite.projectId && projectRole(invite.projectId)) };
    await acceptInvite(db, user.uid, card, invite, already, duplicatesOf(invite, inviteRows).map((i) => i.id));
    setCurrentOrgId(invite.orgId);
    navigate(invite.projectId ? `/projects/${invite.projectId}` : '/projects');
  });
  const decline = () => run(async () => {
    await declineInvite(db, [invite.id, ...duplicatesOf(invite, inviteRows).map((i) => i.id)]);
    // The invitation leaves the list once the database confirms; the page says what happened.
    onDeclined?.(invite);
  });

  return (
    <Tag className={`invite-card ${className}`} aria-label={`Invitation to join ${invite.orgName}`}>
      <span className="invite-kind">Invitation</span>
      <h2 className="ent-org invite-org">{invite.orgName}</h2>
      <p className="muted-sm">
        {invite.invitedByName} invited you as {(ORG_ROLE[invite.orgRole] || 'member').toLowerCase()}
        {invite.projectName && <> and to the project <strong className="ent-project">{invite.projectName}</strong> as {(PROJECT_ROLE[invite.projectRole] || 'contributor').toLowerCase()}</>}.
        {invite.createdAt && <> <span className="invite-when">{formatWhen(invite.createdAt)}</span></>}
      </p>
      {expired ? (
        <p className="muted-sm">This invitation has expired. Ask {invite.invitedByName} for a new one.</p>
      ) : (
        <div className="row-gap">
          <button type="button" className="pill pill-sm" onClick={accept} disabled={busy}>{busy ? 'Working…' : 'Accept invitation'}</button>
          <button type="button" className="textlink small" onClick={decline} disabled={busy}>Decline</button>
        </div>
      )}
      <ErrorNote>{error}</ErrorNote>
    </Tag>
  );
}
