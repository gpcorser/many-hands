import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { db } from '../firebase.js';
import { useAuth } from '../lib/auth.jsx';
import { useData } from '../lib/data.jsx';
import { useAction } from '../lib/errors.js';
import { ORG_ROLE, PROJECT_ROLE } from '../lib/model.js';
import { acceptInvite, isExpired, watchMyInvites } from '../services/invites.js';
import { PageBar } from '../components/Layout.jsx';
import { ErrorNote, InfoTip } from '../components/ui.jsx';

function VerifyEmail() {
  const { user, sendVerification, refreshVerification } = useAuth();
  const [note, setNote] = useState('');
  const { busy, error, run } = useAction();
  return (
    <div className="choice choice-tight">
      <InfoTip label="Why email confirmation is required"
        text="Invitations are tied to an email address. To keep them safe, they can only be seen and accepted after that address is confirmed.">
        {(button) => <h2 className="head-with-info">Confirm your email first {button}</h2>}
      </InfoTip>
      <p className="muted-sm">Email confirmation required for <strong className="wrap">{user.email}</strong>.</p>
      <div className="row-gap">
        <button type="button" className="pill" disabled={busy}
          onClick={() => run(async () => { await sendVerification(); setNote(`We sent a confirmation link to ${user.email}. Open it, then come back here.`); })}>
          Send confirmation email
        </button>
        <button type="button" className="textlink" disabled={busy}
          onClick={() => run(async () => { setNote(await refreshVerification() ? '' : "Not confirmed yet. Open the link in the email, then try again."); })}>
          I've confirmed it
        </button>
      </div>
      {note && <p role="status" className="muted-sm">{note}</p>}
      <ErrorNote>{error}</ErrorNote>
    </div>
  );
}

function InviteCard({ invite }) {
  const { user, card } = useAuth();
  const { orgById, projectById, setCurrentOrgId } = useData();
  const navigate = useNavigate();
  const { busy, error, run } = useAction();
  const expired = isExpired(invite);
  const accept = () => run(async () => {
    await acceptInvite(db, user.uid, card, invite, { org: orgById.has(invite.orgId), project: Boolean(invite.projectId && projectById.has(invite.projectId)) });
    setCurrentOrgId(invite.orgId);
    navigate(invite.projectId ? `/projects/${invite.projectId}` : '/projects');
  });
  return (
    <li className="choice choice-tight">
      <h2 className="ent-org">{invite.orgName}</h2>
      <p className="muted-sm">
        {invite.invitedByName} invited you as {ORG_ROLE[invite.orgRole].toLowerCase()}
        {invite.projectName && <> and to the project <strong className="ent-project">{invite.projectName}</strong> as {PROJECT_ROLE[invite.projectRole].toLowerCase()}</>}.
      </p>
      {expired ? (
        <p className="muted-sm">This invitation has expired. Ask {invite.invitedByName} for a new one.</p>
      ) : (
        <button type="button" className="pill pill-sm" onClick={accept} disabled={busy}>{busy ? 'Joining…' : 'Accept and join'}</button>
      )}
      <ErrorNote>{error}</ErrorNote>
    </li>
  );
}

export default function Invites() {
  const { user, emailVerified } = useAuth();
  const [rows, setRows] = useState(null);
  useEffect(() => {
    if (!emailVerified) return undefined;
    return watchMyInvites(db, user.email, setRows, (e) => { console.error(e); setRows([]); });
  }, [emailVerified, user.email]);
  const pending = (rows || []).filter((i) => i.status === 'pending');

  return (
    <>
      <PageBar title="Invitations" back={{ to: '/me', label: 'Me' }} />
      <div className="page-body page-tight">
        {!emailVerified ? <VerifyEmail /> : rows === null ? <p className="muted">Loading…</p> : pending.length ? (
          <ul className="stack-md">{pending.map((i) => <InviteCard key={i.id} invite={i} />)}</ul>
        ) : (
          <p className="empty">No invitations for <span className="wrap">{user.email}</span>. An invitation must be made out to this exact address.</p>
        )}
      </div>
    </>
  );
}
