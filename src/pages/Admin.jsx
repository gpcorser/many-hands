import { useEffect, useState } from 'react';
import { collection, onSnapshot } from 'firebase/firestore';
import { db } from '../firebase.js';
import { useAction } from '../lib/errors.js';
import { unbanMember } from '../services/admin.js';
import { PageBar } from '../components/Layout.jsx';
import { Avatar, ErrorNote, InfoTip, formatWhen } from '../components/ui.jsx';

function BanRow({ ban }) {
  const { busy, error, run } = useAction();
  return (
    <li className="admin-row">
      <div className="admin-row-main">
        <Avatar id={ban.id} name={ban.name} size={40} />
        <span className="admin-row-text">
          <strong>{ban.name || 'Unknown member'}</strong>
          <span className="wrap">{ban.email}</span>
          <span>Removed {formatWhen(ban.createdAt).toLowerCase()}</span>
        </span>
      </div>
      <div className="admin-row-actions">
        <button type="button" className="textlink" disabled={busy} onClick={() => run(() => unbanMember(db, ban))}>
          {busy ? 'Letting back in…' : 'Let back in'}
        </button>
      </div>
      <ErrorNote>{error}</ErrorNote>
    </li>
  );
}

// App admins (set in the Firebase console) can only manage app-wide removals here.
// Organization membership is managed by each organization's owner and administrators.
export default function Admin() {
  const [bans, setBans] = useState(null);
  useEffect(() => onSnapshot(
    collection(db, 'bans'),
    (s) => setBans(s.docs.map((d) => ({ id: d.id, ...d.data() }))),
    (error) => {
      console.error(error);
      setBans([]);
    },
  ), []);

  return (
    <>
      <PageBar title="Removed accounts" sub="App admin">
        <InfoTip label="About removed accounts"
          text="Accounts removed from the whole app. App admins can't see an organization's tasks or members without membership in it. To remove a member from one organization, use that organization's page." />
      </PageBar>
      <div className="page-body page-tight">
        {bans === null ? <p className="empty">Loading…</p> : bans.length ? (
          <ul className="admin-list">{bans.map((b) => <BanRow key={b.id} ban={b} />)}</ul>
        ) : <p className="empty">Nobody has been removed.</p>}
      </div>
    </>
  );
}
