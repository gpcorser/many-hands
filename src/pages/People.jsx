import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useData } from '../lib/data.jsx';
import { filterMembers } from '../lib/filter.js';
import { ORG_ROLE, orgCompactName } from '../lib/model.js';
import { OrgSwitcher, PageBar } from '../components/Layout.jsx';
import { Avatar, Icons, OrgName } from '../components/ui.jsx';
import { GetStarted } from './Projects.jsx';

export default function People() {
  const { uid, currentOrg, directory, tasks, orgs } = useData();
  const [search, setSearch] = useState('');
  const searchRef = useRef(null);

  if (!currentOrg) {
    return (
      <>
        <PageBar title="People" />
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
      {/* The organization is named once: in the switcher, or (with only one) as the bar's context line. */}
      <PageBar title="People" sub={orgs.length < 2 ? <OrgName>{currentOrg.kind === 'personal' ? 'Personal · only you' : orgCompactName(currentOrg)}</OrgName> : null}>
        <OrgSwitcher />
      </PageBar>
      <div className="page-body page-tight">
        {everyone.length > 4 && (
          <div className="list-tools member-tools" role="search">
            <label className="sr-only" htmlFor="member-search">Search people by name, email or phone</label>
            <input id="member-search" ref={searchRef} type="search" className="field" placeholder="Search by name, email or phone"
              autoComplete="off" value={search} onChange={(e) => setSearch(e.target.value)} />
            {query && <p className="muted-sm" aria-live="polite">Showing {shown.length} of {everyone.length}</p>}
          </div>
        )}
        <ul className="row-list">
          {shown.map((m) => (
            <li key={m.uid}>
              <Link to={m.uid === uid ? '/me' : `/people/${m.uid}?org=${encodeURIComponent(currentOrg.id)}`} className="person-row">
                <Avatar id={m.uid} name={m.name} size={36} />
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
          <p className="quick-links"><Link to="/org" className="textlink">Organization details and invitations<Icons.chevron /></Link></p>
        )}
      </div>
    </>
  );
}
