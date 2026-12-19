import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useData } from '../lib/data.jsx';
import { filterMembers } from '../lib/filter.js';
import { ORG_ROLE } from '../lib/model.js';
import { OrgSwitcher, PageHead, TopBar } from '../components/Layout.jsx';
import { Avatar, Icons, OrgName } from '../components/ui.jsx';
import { GetStarted } from './Projects.jsx';

export default function People() {
  const { uid, currentOrg, directory, tasks } = useData();
  const [search, setSearch] = useState('');
  const searchRef = useRef(null);

  if (!currentOrg) {
    return (
      <>
        <TopBar>People</TopBar>
        <PageHead title="People." />
        <GetStarted />
      </>
    );
  }

  const everyone = directory(currentOrg.id).map((m) => ({ ...m, id: m.uid }));
  const shown = filterMembers(everyone, search);
  const query = search.trim();
  // Open tasks each person holds that I can see. Never counts anything I can't see.
  const load = new Map();
  for (const t of tasks) if (t.assigneeId && t.status !== 'done') load.set(t.assigneeId, (load.get(t.assigneeId) || 0) + 1);

  return (
    <>
      <TopBar>People</TopBar>
      <PageHead eyebrow={<OrgName>{currentOrg.kind === 'personal' ? 'Personal · only you' : currentOrg.name}</OrgName>} title="People.">
        <OrgSwitcher />
      </PageHead>
      <div className="page-body">
        {everyone.length > 4 && (
          <div className="list-tools member-tools" role="search">
            <label className="sr-only" htmlFor="member-search">Search people by name, email or phone</label>
            <input id="member-search" ref={searchRef} type="search" className="field" placeholder="Search by name, email or phone"
              autoComplete="off" value={search} onChange={(e) => setSearch(e.target.value)} />
            {query && <p className="muted-sm" aria-live="polite">Showing {shown.length} of {everyone.length}</p>}
          </div>
        )}
        <ul className="plain-list">
          {shown.map((m) => (
            <li key={m.uid}>
              <Link to={m.uid === uid ? '/me' : `/people/${m.uid}?org=${encodeURIComponent(currentOrg.id)}`} className="person-row">
                <Avatar id={m.uid} name={m.name} size={44} />
                <span className="stack-xs person-row-text">
                  <strong>{m.name}{m.uid === uid && ' (you)'}</strong>
                  <span className="muted-sm">
                    {ORG_ROLE[m.role]}{load.get(m.uid) ? ` · ${load.get(m.uid)} open ${load.get(m.uid) === 1 ? 'task' : 'tasks'} you can see` : ''}
                  </span>
                </span>
                <Icons.chevron />
              </Link>
            </li>
          ))}
        </ul>
        {query && !shown.length && (
          <p className="empty">Nobody matches "{query}". <button type="button" className="textlink" onClick={() => { setSearch(''); searchRef.current?.focus(); }}>Clear search</button></p>
        )}
        {currentOrg.kind === 'org' && (
          <p className="quick-links"><Link to="/org" className="textlink">Members and invitations<Icons.chevron /></Link></p>
        )}
      </div>
    </>
  );
}
