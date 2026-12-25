import { useState } from 'react';
import { useAuth } from '../lib/auth.jsx';
import { useData } from '../lib/data.jsx';
import { useAction } from '../lib/errors.js';
import { PageBar } from '../components/Layout.jsx';
import InvitationCard from '../components/Invitation.jsx';
import { ErrorNote, InfoTip } from '../components/ui.jsx';

export function VerifyEmail() {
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

export default function Invites() {
  const { user, emailVerified } = useAuth();
  const { invitations, invitationsLoaded } = useData();
  const [note, setNote] = useState('');

  return (
    <>
      <PageBar title="Invitations" back={{ to: '/me', label: 'Me' }} />
      <div className="page-body page-tight">
        {note && <p role="status" className="note-box">{note}</p>}
        {!emailVerified ? <VerifyEmail /> : !invitationsLoaded ? <p className="muted">Loading…</p> : invitations.length ? (
          <ul className="stack-md">{invitations.map((i) => (
            <InvitationCard key={i.id} invite={i} onDeclined={(inv) => setNote(`Declined the invitation to ${inv.orgName}.`)} />
          ))}</ul>
        ) : (
          <p className="empty">No open invitations for <span className="wrap">{user.email}</span>. Invitations also appear in Messages. An invitation must be made out to this exact address.</p>
        )}
      </div>
    </>
  );
}
