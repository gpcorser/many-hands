import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useData } from '../lib/data.jsx';
import { filterMembers } from '../lib/filter.js';
import { peopleExpansion, readVisit, writeVisit } from '../lib/board.js';
import { orgRoleLabel, orgCompactName, orgFullName } from '../lib/model.js';
import { peopleByOrg } from '../lib/people.js';
import { PageBar } from '../components/Layout.jsx';
import { GroupsButton, TreeOrgName, TreeTools, TriButton } from '../components/TaskTree.jsx';
import { InvitePanel } from '../components/Invite.jsx';
import { useDisplay } from '../lib/display.jsx';
import { Avatar, Icons } from '../components/ui.jsx';
import PersonAvatar from '../components/PersonAvatar.jsx';

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/**
 * Everyone else I share an organization with, grouped by organization (blue headings). Someone in two of
 * my organizations is listed under both, with that organization's role. I'm not listed (by account id):
 * this screen is for finding other people; my own profile is under Me. Only directories of organizations I
 * belong to are ever loaded, and Personal workspaces are never listed (src/lib/people.js).
 */
export default function People() {
  const { uid, orgs, directory, currentOrg } = useData();
  const { tight } = useDisplay();
  const [search, setSearch] = useState('');
  const [inviting, setInviting] = useState(false);
  const searchRef = useRef(null);
  // Lists start open. Closed organizations are remembered for this visit only (see board.js).
  const [closed, setClosed] = useState(() => new Set(readVisit('people', uid)?.closed || []));
  useEffect(() => { writeVisit('people', uid, { closed: [...closed] }); }, [uid, closed]);
  // While searching, every group with a match starts open; closing one is temporary and never changes the
  // remembered state, so clearing the search brings it back.
  const [searchClosed, setSearchClosed] = useState(() => new Set());
  const searching = Boolean(search.trim());
  useEffect(() => { if (!searching) setSearchClosed(new Set()); }, [searching]);
  useEffect(() => {
    const onVisit = (e) => { if (e.detail === 'people') { setClosed(new Set()); setSearch(''); setInviting(false); } };
    window.addEventListener('mh-visit', onVisit);
    return () => window.removeEventListener('mh-visit', onVisit);
  }, []);

  const shared = orgs.filter((o) => o.kind === 'org');
  if (!shared.length) {
    return (
      <>
        <PageBar title="Members" />
        <div className="page-body page-tight">
          <p className="muted">Members appear here once you're in an organization. Your Personal workspace is only you.</p>
          <p><Link to="/projects" className="textlink">Start or join an organization<Icons.chevron /></Link></p>
        </div>
      </>
    );
  }

  const query = search.trim();
  // Everyone but me (by account id). Search and counts use only these.
  const others = peopleByOrg(orgs, directory, undefined, { excludeUid: uid });
  const groups = peopleByOrg(orgs, directory, (list) => filterMembers(list, search), { searching, excludeUid: uid });
  const everyoneCount = new Set(others.flatMap((g) => g.members.map((m) => m.uid))).size;
  const flip = (prev, id) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  };
  const isOpen = (id) => (searching ? !searchClosed.has(id) : !closed.has(id));
  const toggle = (id) => (searching ? setSearchClosed((prev) => flip(prev, id)) : setClosed((prev) => flip(prev, id)));
  const ids = groups.map((g) => g.org.id);
  const setAll = (open) => (searching ? setSearchClosed(new Set(open ? [] : ids)) : setClosed(new Set(open ? [] : ids)));

  const personLink = (m, org) => `/people/${m.uid}?org=${encodeURIComponent(org.id)}`;

  return (
    <>
      <PageBar title="Members">
        <button type="button" className={`icon-btn${inviting ? ' is-on' : ''}`} aria-expanded={inviting} aria-controls="people-invite"
          aria-label="Invite member" onClick={() => setInviting((v) => !v)}>
          <Icons.plus />
        </button>
      </PageBar>
      <div className="page-body page-tight">
        {inviting && <div id="people-invite"><InvitePanel defaultOrgId={currentOrg?.id} onCancel={() => setInviting(false)} /></div>}
        {everyoneCount > 4 && (
          <div className="list-tools member-tools" role="search">
            <label className="sr-only" htmlFor="member-search">Search members by name, email or phone</label>
            <input id="member-search" ref={searchRef} type="search" className="field field-compact" placeholder="Search by name, email or phone"
              autoComplete="off" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
        )}
        {!tight && groups.length > 0 && (
          <TreeTools label="List tools"><GroupsButton label={peopleExpansion(ids, isOpen)} onExpand={() => setAll(true)} onCollapse={() => setAll(false)} /></TreeTools>
        )}
        {!others.length ? (
          <p className="empty">No other members.</p>
        ) : query && !groups.length ? (
          <p className="empty">No member matches "{query}". <button type="button" className="textlink" onClick={() => { setSearch(''); searchRef.current?.focus(); }}>Clear search</button></p>
        ) : tight ? (
          // Tight display: one row per membership, Org | Member | Role. Someone in two organizations has two rows.
          <div role="table" className="flat flat-people" aria-label="Members by organization">
            <div role="rowgroup">
              <div role="row" className="flat-row flat-head">
                <span role="columnheader" className="flat-th c-org">Org</span>
                <span role="columnheader" className="flat-th c-member">Member</span>
                <span role="columnheader" className="flat-th c-role">Role</span>
              </div>
            </div>
            <div role="rowgroup">
              {groups.flatMap(({ org, members }) => members.map((m) => (
                <div role="row" key={`${org.id}:${m.uid}`} className="flat-row">
                  <span role="cell" className="flat-td c-org ent-org">
                    <span aria-hidden="true" className="flat-clip">{orgCompactName(org)}</span><span className="sr-only">{orgFullName(org)}</span>
                  </span>
                  <span role="cell" className="flat-td c-member">
                    <Link to={personLink(m, org)} className="stretched flat-title">{m.name}</Link>
                  </span>
                  <span role="cell" className="flat-td c-role muted-sm">{orgRoleLabel(m.role)}</span>
                </div>
              )))}
            </div>
          </div>
        ) : (
          <ul className="tree people-tree" aria-label="Members by organization">
            {groups.map(({ org, members, total }) => {
              const open = isOpen(org.id);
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
                        {/* The organization travels with the link, so the member page opens "In <this organization>". */}
                        <Link to={personLink(m, org)} className="person-row">
                          <PersonAvatar uid={m.uid} name={m.name} orgId={org.id} size={32} />
                          <span className="person-row-text">
                            <strong>{m.name}</strong>
                            <span className="muted-sm nowrap"> · {orgRoleLabel(m.role)}</span>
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
