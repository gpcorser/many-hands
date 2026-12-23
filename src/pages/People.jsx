import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useData } from '../lib/data.jsx';
import { filterMembers } from '../lib/filter.js';
import { readVisit, writeVisit } from '../lib/board.js';
import { ORG_ROLE, orgCompactName, orgFullName } from '../lib/model.js';
import { peopleByOrg } from '../lib/people.js';
import { PageBar } from '../components/Layout.jsx';
import { TreeOrgName, TreeTools, TriButton } from '../components/TaskTree.jsx';
import { InvitePanel } from '../components/Invite.jsx';
import { useDisplay } from '../lib/display.jsx';
import { Avatar, Icons } from '../components/ui.jsx';
import PersonAvatar from '../components/PersonAvatar.jsx';

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/**
 * Everyone I share an organization with, grouped by organization (blue headings). Someone in two of my
 * organizations is listed under both, with that organization's role. Only directories of organizations I
 * belong to are ever loaded, and Personal workspaces are never listed (src/lib/people.js).
 */
export default function People() {
  const { uid, orgs, directory, personById, currentOrg } = useData();
  const { tight } = useDisplay();
  const [search, setSearch] = useState('');
  const [inviting, setInviting] = useState(false);
  const searchRef = useRef(null);
  // Lists start open. Closed organizations are remembered for this visit only (see board.js).
  const [closed, setClosed] = useState(() => new Set(readVisit('people', uid)?.closed || []));
  useEffect(() => { writeVisit('people', uid, { closed: [...closed] }); }, [uid, closed]);
  useEffect(() => {
    const onVisit = (e) => { if (e.detail === 'people') { setClosed(new Set()); setSearch(''); setInviting(false); } };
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

  const personLink = (m, org) => (m.uid === uid ? '/me' : `/people/${m.uid}?org=${encodeURIComponent(org.id)}`);

  return (
    <>
      <PageBar title="People">
        <button type="button" className={`icon-btn${inviting ? ' is-on' : ''}`} aria-expanded={inviting} aria-controls="people-invite"
          aria-label="Invite member" onClick={() => setInviting((v) => !v)}>
          <Icons.plus />
        </button>
      </PageBar>
      <div className="page-body page-tight">
        {inviting && <div id="people-invite"><InvitePanel defaultOrgId={currentOrg?.id} onCancel={() => setInviting(false)} /></div>}
        {everyoneCount > 4 && (
          <div className="list-tools member-tools" role="search">
            <label className="sr-only" htmlFor="member-search">Search people by name, email or phone</label>
            <input id="member-search" ref={searchRef} type="search" className="field field-compact" placeholder="Search by name, email or phone"
              autoComplete="off" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
        )}
        {!tight && groups.length > 0 && (
          <TreeTools onExpand={() => setClosed(new Set())} onCollapse={() => setClosed(new Set(groups.map((g) => g.org.id)))} />
        )}
        {query && !groups.length ? (
          <p className="empty">Nobody matches "{query}". <button type="button" className="textlink" onClick={() => { setSearch(''); searchRef.current?.focus(); }}>Clear search</button></p>
        ) : tight ? (
          // Tight display: one row per membership, Org | Member | Role. Someone in two organizations has two rows.
          <div role="table" className="flat flat-people" aria-label="People by organization">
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
                    <Link to={personLink(m, org)} className="stretched flat-title">{m.name}{m.uid === uid && ' (you)'}</Link>
                  </span>
                  <span role="cell" className="flat-td c-role muted-sm">{ORG_ROLE[m.role]}</span>
                </div>
              )))}
            </div>
          </div>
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
                        <Link to={personLink(m, org)} className="person-row">
                          <PersonAvatar uid={m.uid} name={m.name} orgId={org.id} size={32} />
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
