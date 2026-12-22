import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useData } from '../lib/data.jsx';
import { filterMembers } from '../lib/filter.js';
import { readVisit, writeVisit } from '../lib/board.js';
import { ORG_ROLE, orgFullName } from '../lib/model.js';
import { peopleByOrg } from '../lib/people.js';
import { PageBar } from '../components/Layout.jsx';
import { TreeOrgName, TriButton } from '../components/TaskTree.jsx';
import { Avatar, Icons } from '../components/ui.jsx';

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/**
 * Everyone I share an organization with, grouped by organization (blue headings). Someone in two of my
 * organizations is listed under both, with that organization's role. Only directories of organizations I
 * belong to are ever loaded, and Personal workspaces are never listed (src/lib/people.js).
 */
export default function People() {
  const { uid, orgs, directory, personById } = useData();
  const [search, setSearch] = useState('');
  const searchRef = useRef(null);
  // Lists start open. Closed organizations are remembered for this visit only (see board.js).
  const [closed, setClosed] = useState(() => new Set(readVisit('people', uid)?.closed || []));
  useEffect(() => { writeVisit('people', uid, { closed: [...closed] }); }, [uid, closed]);
  useEffect(() => {
    const onVisit = (e) => { if (e.detail === 'people') { setClosed(new Set()); setSearch(''); } };
    window.addEventListener('mh-visit', onVisit);
    return () => window.removeEventListener('mh-visit', onVisit);
  }, []);

  const shared = orgs.filter((o) => o.kind === 'org');
  if (!shared.length) {
    return (
      <>
        <PageBar title="People" />
        <div className="page-body page-tight">
          <p className="muted">People appear here once you're in an organization. Your Personal workspace is only you.</p>
          <p><Link to="/projects" className="textlink">Start or join an organization<Icons.chevron /></Link></p>
        </div>
      </>
    );
  }

  const query = search.trim();
  const groups = peopleByOrg(orgs, directory, (list) => filterMembers(list, search), { searching: Boolean(query) });
  const everyoneCount = [...personById.keys()].length;
  const toggle = (id) => setClosed((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  });

  return (
    <>
      <PageBar title="People" />
      <div className="page-body page-tight">
        {everyoneCount > 4 && (
          <div className="list-tools member-tools" role="search">
            <label className="sr-only" htmlFor="member-search">Search people by name, email or phone</label>
            <input id="member-search" ref={searchRef} type="search" className="field field-compact" placeholder="Search by name, email or phone"
              autoComplete="off" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
        )}
        {query && !groups.length ? (
          <p className="empty">Nobody matches "{query}". <button type="button" className="textlink" onClick={() => { setSearch(''); searchRef.current?.focus(); }}>Clear search</button></p>
        ) : (
          <ul className="tree people-tree" aria-label="People by organization">
            {groups.map(({ org, members, total }) => {
              // While searching, every group with a match is shown open.
              const open = Boolean(query) || !closed.has(org.id);
              const kids = `people-o-${org.id}`;
              return (
                <li key={org.id} className="tree-org-item">
                  <div className="tree-row tree-org">
                    <TriButton open={open} name={orgFullName(org)} controls={kids} onToggle={() => toggle(org.id)} />
                    <span className="tree-text">
                      <TreeOrgName org={org}>{orgFullName(org)}</TreeOrgName>
                      <span className="tree-count">{query ? `${members.length} of ${plural(total, 'member', 'members')}` : plural(total, 'member', 'members')}</span>
                    </span>
                  </div>
                  <ul id={kids} className="row-list people-list" hidden={!open}>
                    {members.map((m) => (
                      <li key={m.uid}>
                        {/* The organization travels with the link, so the person page opens "In <this organization>". */}
                        <Link to={m.uid === uid ? '/me' : `/people/${m.uid}?org=${encodeURIComponent(org.id)}`} className="person-row">
                          <Avatar id={m.uid} name={m.name} size={32} />
                          <span className="person-row-text">
                            <strong>{m.name}{m.uid === uid && ' (you)'}</strong>
                            <span className="muted-sm nowrap"> · {ORG_ROLE[m.role]}</span>
                          </span>
                          <Icons.chevron />
                        </Link>
                      </li>
                    ))}
                  </ul>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </>
  );
}
