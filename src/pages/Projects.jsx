import { useEffect, useId, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { db } from '../firebase.js';
import { useAuth } from '../lib/auth.jsx';
import { useData } from '../lib/data.jsx';
import { useAction } from '../lib/errors.js';
import { canInvite } from '../lib/permissions.js';
import { SHORT_LABEL_HELP, SHORT_LABEL_MAX, orgFullName, personalOrgId, shortLabelProblem } from '../lib/model.js';
import {
  BOARD_COLUMNS, DEFAULT_SORT, ariaSort, buildBoard, groupSummary, loadCollapsed, nextSort, plural, saveCollapsed,
} from '../lib/board.js';
import { createOrganization, createPersonalWorkspace } from '../services/orgs.js';
import { createProject } from '../services/projects.js';
import { TaskLink } from '../components/cards.jsx';
import { ErrorNote, Icons, PopMenu, StatusBadge } from '../components/ui.jsx';

// Phones get the two-line row; from this width up the five-column table is readable.
const TABLE_QUERY = '(min-width: 640px)';
function useMatches(queryText) {
  const get = () => (typeof window !== 'undefined' && window.matchMedia ? window.matchMedia(queryText).matches : true);
  const [matches, setMatches] = useState(get);
  useEffect(() => {
    if (!window.matchMedia) return undefined;
    const list = window.matchMedia(queryText);
    const update = () => setMatches(list.matches);
    update();
    list.addEventListener('change', update);
    return () => list.removeEventListener('change', update);
  }, [queryText]);
  return matches;
}

/** Organization name plus the optional short label. Used here and on the organization page. */
export function OrgFields({ name, setName, label, setLabel, idPrefix }) {
  const problem = shortLabelProblem(label);
  return (
    <>
      <label className="lbl" htmlFor={`${idPrefix}-name`}>Organization name
        <input id={`${idPrefix}-name`} className="field" required maxLength={80} placeholder="e.g. Alano Club"
          value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <label className="lbl" htmlFor={`${idPrefix}-label`}>Short label <span className="muted-sm">(optional)</span>
        <input id={`${idPrefix}-label`} className="field field-label-input" maxLength={SHORT_LABEL_MAX} placeholder="e.g. ALNO"
          autoCapitalize="characters" autoComplete="off" spellCheck={false}
          aria-describedby={`${idPrefix}-label-help${problem ? ` ${idPrefix}-label-err` : ''}`}
          aria-invalid={problem ? 'true' : undefined}
          value={label} onChange={(e) => setLabel(e.target.value)} />
        <span id={`${idPrefix}-label-help`} className="hint">
          {SHORT_LABEL_HELP} One word, up to {SHORT_LABEL_MAX} letters or digits.
        </span>
        {problem && <span id={`${idPrefix}-label-err`} className="field-error" role="alert">{problem}</span>}
      </label>
    </>
  );
}

function NewOrgForm({ onDone, onCancel }) {
  const { user, card } = useAuth();
  const { setCurrentOrgId } = useData();
  const [name, setName] = useState('');
  const [label, setLabel] = useState('');
  const { busy, error, run } = useAction();
  const bad = Boolean(shortLabelProblem(label));
  return (
    <form className="inline-create" aria-label="New organization" onSubmit={(e) => {
      e.preventDefault();
      if (bad) return;
      run(async () => {
        const orgId = await createOrganization(db, user.uid, card, name, { shortLabel: label });
        setCurrentOrgId(orgId);
        onDone?.(orgId);
      });
    }}>
      <p className="muted-sm">For a club, association or team. You'll be its owner and can invite people. Everyone you invite sees all of its projects and tasks.</p>
      <OrgFields name={name} setName={setName} label={label} setLabel={setLabel} idPrefix="new-org" />
      <ErrorNote>{error}</ErrorNote>
      <div className="row-gap">
        <button type="submit" className="pill" disabled={busy || !name.trim() || bad}>{busy ? 'Creating…' : 'Create organization'}</button>
        {onCancel && <button type="button" className="textlink" onClick={onCancel}>Cancel</button>}
      </div>
    </form>
  );
}

function NewProjectForm({ orgs, defaultOrgId, onCancel }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [orgId, setOrgId] = useState(defaultOrgId || orgs[0]?.id || '');
  const [name, setName] = useState('');
  const { busy, error, run } = useAction();
  const uid = useId();
  return (
    <form className="inline-create" aria-label="New project" onSubmit={(e) => {
      e.preventDefault();
      run(async () => navigate(`/projects/${await createProject(db, user.uid, orgId, { name })}`));
    }}>
      {orgs.length > 1 && (
        <div className="lbl">
          <label htmlFor={`${uid}-org`}>Organization</label>
          <select id={`${uid}-org`} className="field select ent-org" value={orgId} onChange={(e) => setOrgId(e.target.value)}>
            {orgs.map((o) => <option key={o.id} value={o.id}>{orgFullName(o)}</option>)}
          </select>
        </div>
      )}
      <label className="lbl">Project name
        <input className="field" autoFocus required maxLength={120} placeholder="e.g. Spring clean-up" value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <p className="muted-sm">You'll manage it. Everyone in the organization can see it; you choose who works on it.</p>
      <ErrorNote>{error}</ErrorNote>
      <div className="row-gap">
        <button type="submit" className="pill" disabled={busy || !name.trim() || !orgId}>{busy ? 'Creating…' : 'Create project'}</button>
        <button type="button" className="textlink" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

function InvitePicker({ orgs, onCancel }) {
  const { setCurrentOrgId } = useData();
  const navigate = useNavigate();
  const [orgId, setOrgId] = useState(orgs[0]?.id || '');
  return (
    <form className="inline-create" aria-label="Invite people" onSubmit={(e) => {
      e.preventDefault();
      setCurrentOrgId(orgId);
      navigate('/org#invite');
    }}>
      <div className="lbl">
        <label htmlFor="invite-org">Invite people to</label>
        <select id="invite-org" className="field select ent-org" value={orgId} onChange={(e) => setOrgId(e.target.value)}>
          {orgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
        </select>
      </div>
      <div className="row-gap">
        <button type="submit" className="pill">Continue</button>
        <button type="button" className="textlink" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

/** For people with nothing yet: a private list, a new organization, or an invitation. */
export function GetStarted() {
  const { user, card } = useAuth();
  const { orgById, currentOrg, setCurrentOrgId } = useData();
  const navigate = useNavigate();
  const { busy, error, run } = useAction();
  const [orgOpen, setOrgOpen] = useState(false);
  const [projectOpen, setProjectOpen] = useState(false);
  const hasPersonal = orgById.has(personalOrgId(user.uid));

  const startPersonal = () => run(async () => {
    const orgId = hasPersonal ? personalOrgId(user.uid) : await createPersonalWorkspace(db, user.uid, card);
    const projectId = await createProject(db, user.uid, orgId, { name: 'My list' });
    setCurrentOrgId(orgId);
    navigate(`/projects/${projectId}`);
  });

  return (
    <div className="page-body get-started">
      <p className="lede-sm">You aren't in any projects yet. Pick one way to start:</p>
      <div className="choice">
        <h2>Keep a private list</h2>
        <p className="muted">Only you can ever see it.</p>
        <button type="button" className="pill" onClick={startPersonal} disabled={busy}>{busy ? 'Starting…' : 'Start my private list'}</button>
        <ErrorNote>{error}</ErrorNote>
      </div>
      {currentOrg && currentOrg.kind === 'org' && (
        <div className="choice">
          <h2>Start a project in <span className="ent-org">{currentOrg.name}</span></h2>
          {projectOpen ? <NewProjectForm orgs={[currentOrg]} defaultOrgId={currentOrg.id} onCancel={() => setProjectOpen(false)} /> : (
            <>
              <p className="muted">You'll manage it and choose who works on it.</p>
              <button type="button" className="pill pill-plain" onClick={() => setProjectOpen(true)}>New project</button>
            </>
          )}
        </div>
      )}
      <div className="choice">
        <h2>Start an organization</h2>
        {orgOpen ? <NewOrgForm onDone={() => setOrgOpen(false)} onCancel={() => setOrgOpen(false)} /> : (
          <>
            <p className="muted">For a club, association or team. You'll be its owner and can invite people.</p>
            <button type="button" className="pill pill-plain" onClick={() => setOrgOpen(true)}>New organization</button>
          </>
        )}
      </div>
      <div className="choice">
        <h2>Joining someone else's?</h2>
        <p className="muted">Ask them to invite the email you signed up with, then check your invitations.</p>
        <Link to="/invites" className="textlink">Check invitations<Icons.chevron /></Link>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ the board
const Triangle = ({ open }) => (
  <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" className={`tri${open ? ' is-open' : ''}`}>
    <path d="M4 2.5l6 4.5-6 4.5z" fill="currentColor" />
  </svg>
);
const SortArrow = ({ dir }) => (
  <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" className="sort-arrow" fill="none" stroke="currentColor" strokeWidth="1.8">
    {dir === 'asc' ? <path d="M3 7.5L6 4.5l3 3" /> : dir === 'desc' ? <path d="M3 4.5l3 3 3-3" /> : <path d="M3 5l3-2.5L9 5M3 7l3 2.5L9 7" opacity="0.45" />}
  </svg>
);
const COLUMN_NAME = { org: 'organization', project: 'project', task: 'task', person: 'person', status: 'status' };
const sortDescription = (sort, key) => (sort.key === key
  ? `Sorted by ${COLUMN_NAME[key]}, ${sort.dir === 'asc' ? 'ascending' : 'descending'}. Activate to sort ${sort.dir === 'asc' ? 'descending' : 'ascending'}.`
  : `Sort by ${COLUMN_NAME[key]}.`);

function GroupHeader({ group, open, onToggle, controls, includeDone, state }) {
  const { setCurrentOrgId } = useData();
  const isOrg = group.org.kind === 'org';
  return (
    <div className="board-group-head">
      <button type="button" className="tri-btn" aria-expanded={open} aria-controls={controls} onClick={onToggle}
        aria-label={`${open ? 'Collapse' : 'Expand'} ${group.full}`}>
        <Triangle open={open} />
      </button>
      <span className="board-group-text">
        <span className="board-org-name ent-org">{group.full}</span>
        <span className="muted-sm">{state === 'ready' ? groupSummary(group, includeDone) : state === 'failed' ? 'Not available' : 'Loading…'}</span>
      </span>
      {isOrg && (
        <Link to="/org" className="textlink small board-org-link" onClick={() => setCurrentOrgId(group.org.id)}
          aria-label={`Details and members of ${group.org.name}`}>Details</Link>
      )}
    </div>
  );
}

function GroupNotice({ state, group, searching }) {
  if (state === 'loading') return <p className="board-note" role="status">Loading projects and tasks…</p>;
  if (state === 'failed') {
    return (
      <p className="board-note board-note-error" role="alert">
        Couldn't load this organization's projects and tasks.{' '}
        <button type="button" className="textlink" onClick={() => window.location.reload()}>Try again</button>
      </p>
    );
  }
  if (!group.rows.length) return <p className="board-note">{searching ? 'No matches here.' : 'No projects yet.'}</p>;
  return null;
}

function TableBoard({ groups, sort, setSort, collapsed, toggle, includeDone, stateOf, searching }) {
  return (
    <table className="board-table">
      <caption className="sr-only">Projects and tasks by organization. Column headings sort; Org changes the order of organizations.</caption>
      <colgroup>
        <col className="c-org" /><col className="c-project" /><col className="c-task" /><col className="c-person" /><col className="c-status" />
      </colgroup>
      <thead>
        <tr>
          {BOARD_COLUMNS.map((c) => (
            <th key={c.key} scope="col" aria-sort={ariaSort(sort, c.key)}>
              <button type="button" className={`sort-btn${sort.key === c.key ? ' is-on' : ''}`} onClick={() => setSort(nextSort(sort, c.key))}
                aria-label={`${c.label}. ${sortDescription(sort, c.key)}`}>
                {c.label}<SortArrow dir={sort.key === c.key ? sort.dir : null} />
              </button>
            </th>
          ))}
        </tr>
      </thead>
      {groups.map((g) => {
        const open = !collapsed.has(g.org.id);
        const id = `board-rows-${g.org.id}`;
        const state = stateOf(g.org.id);
        return [
          <tbody key={`${g.org.id}-h`} className="board-group">
            <tr>
              <th scope="colgroup" colSpan={5}>
                <GroupHeader group={g} open={open} onToggle={() => toggle(g.org.id)} controls={id} includeDone={includeDone} state={state} />
              </th>
            </tr>
          </tbody>,
          <tbody key={`${g.org.id}-r`} id={id} hidden={!open}>
            {state !== 'ready' || !g.rows.length ? (
              <tr><td colSpan={5}><GroupNotice state={state} group={g} searching={searching} /></td></tr>
            ) : g.rows.map((r) => (
              <tr key={r.key} className={r.task ? (r.task.status === 'done' ? 'is-done' : '') : 'is-empty'}>
                <td className="c-org"><span className="trunc ent-org" title={g.full}>{r.orgCompact}</span></td>
                <td><Link to={`/projects/${r.project.id}`} className="board-link ent-project">{r.projectName}</Link>{r.project.status === 'archived' && <span className="muted-sm"> (archived)</span>}</td>
                <td>{r.task ? <TaskLink task={r.task} className="board-link board-task">{r.taskTitle}</TaskLink> : <span className="muted-sm">{includeDone ? 'No tasks' : 'No active tasks'}</span>}</td>
                <td className={r.task?.assigneeId ? '' : 'muted-sm'}>{r.person || '—'}</td>
                <td>{r.task ? <StatusBadge status={r.statusKey} /> : <span className="muted-sm">—</span>}</td>
              </tr>
            ))}
          </tbody>,
        ];
      })}
    </table>
  );
}

// Phone sorting, shown in the View menu: one button per column; the current one shows its direction.
function SortOptions({ sort, setSort }) {
  const labelId = useId();
  return (
    <div className="pop-sort" role="group" aria-labelledby={labelId}>
      <span id={labelId} className="pop-label">Sort by</span>
      {BOARD_COLUMNS.map((c) => (
        <button key={c.key} type="button" className={`sort-chip${sort.key === c.key ? ' is-on' : ''}`} aria-pressed={sort.key === c.key}
          onClick={() => setSort(nextSort(sort, c.key))} aria-label={`${c.label}. ${sortDescription(sort, c.key)}`}>
          {c.short}<SortArrow dir={sort.key === c.key ? sort.dir : null} />
        </button>
      ))}
    </div>
  );
}

function ListBoard({ groups, collapsed, toggle, includeDone, stateOf, searching }) {
  return (
    <div className="board-list">
      {groups.map((g) => {
        const open = !collapsed.has(g.org.id);
        const id = `board-list-${g.org.id}`;
        const state = stateOf(g.org.id);
        return (
          <section key={g.org.id} className="board-group" aria-label={g.full}>
            <GroupHeader group={g} open={open} onToggle={() => toggle(g.org.id)} controls={id} includeDone={includeDone} state={state} />
            <div id={id} hidden={!open}>
              {state !== 'ready' || !g.rows.length ? <GroupNotice state={state} group={g} searching={searching} /> : (
                <ul className="board-rows">
                  {g.rows.map((r) => (
                    <li key={r.key} className={`board-row${r.task ? (r.task.status === 'done' ? ' is-done' : '') : ' is-empty'}`}>
                      {r.task ? (
                        <TaskLink task={r.task} className="stretched board-row-title">{r.taskTitle}</TaskLink>
                      ) : (
                        <Link to={`/projects/${r.project.id}`} className="stretched board-row-title muted">
                          {includeDone ? 'No tasks' : 'No active tasks'}<span className="sr-only"> in {r.projectName}</span>
                        </Link>
                      )}
                      <span className="board-row-meta">
                        <Link to={`/projects/${r.project.id}`} className="board-row-project ent-project"><span className="sr-only">Project: </span>{r.projectName}</Link>
                        {r.task && (
                          <>
                            <span className={r.task.assigneeId ? 'board-row-who' : 'board-row-who muted'}><span className="sr-only">Assigned to: </span>{r.person}</span>
                            <StatusBadge status={r.statusKey} />
                          </>
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>
        );
      })}
    </div>
  );
}

export default function Projects() {
  const { uid, orgs, projects, tasks, nameOf, orgLoadState, currentOrg, can } = useData();
  const wide = useMatches(TABLE_QUERY);
  const [panel, setPanel] = useState(null); // 'org' | 'project' | 'invite' | null
  const [query, setQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [includeDone, setIncludeDone] = useState(false);
  const [sort, setSort] = useState(DEFAULT_SORT);
  const [collapsed, setCollapsed] = useState(() => loadCollapsed(uid));
  useEffect(() => setCollapsed(loadCollapsed(uid)), [uid]);

  const board = useMemo(
    () => buildBoard({ orgs, projects, tasks, personName: nameOf, includeDone, query, sort }),
    [orgs, projects, tasks, nameOf, includeDone, query, sort],
  );
  const inviteOrgs = orgs.filter((o) => canInvite(can, o));

  if (!orgs.length) {
    return (
      <>
        <header className="proj-bar"><h1 className="proj-title">Projects</h1></header>
        <GetStarted />
      </>
    );
  }

  const setAndSave = (next) => {
    setCollapsed(next);
    saveCollapsed(uid, next);
  };
  const toggle = (orgId) => {
    const next = new Set(collapsed);
    if (next.has(orgId)) next.delete(orgId);
    else next.add(orgId);
    setAndSave(next);
  };
  const searching = Boolean(query.trim());
  const shared = { groups: board.groups, sort, setSort, collapsed, toggle, includeDone, stateOf: orgLoadState, searching };
  const openPanel = (name) => setPanel(panel === name ? null : name);
  const showSearch = searchOpen || searching;
  const counts = `${plural(board.groups.length, 'organization')} · ${plural(board.projectCount, 'project')} · ${plural(board.taskCount, includeDone ? 'task' : 'active task')}`;

  return (
    <>
      {/* One compact bar: the page's only heading, then search, view options and secondary actions. */}
      <header className="proj-bar">
        <h1 className="proj-title">Projects</h1>
        <button type="button" className={`icon-btn${showSearch ? ' is-on' : ''}`} aria-expanded={showSearch} aria-controls="board-search"
          aria-label="Search projects and tasks" onClick={() => {
            if (showSearch && searching) { setQuery(''); setSearchOpen(false); } else setSearchOpen(!showSearch);
          }}>
          <Icons.search />
        </button>
        <PopMenu label="View options" icon={<Icons.sliders />}>
          {(close) => (
            <>
              <label className="pop-check">
                <input type="checkbox" checked={includeDone} onChange={(e) => setIncludeDone(e.target.checked)} />
                Include done tasks and archived projects
              </label>
              {board.groups.length > 1 && (
                <>
                  <button type="button" className="pop-item" onClick={() => { setAndSave(new Set()); close(); }}>Expand all</button>
                  <button type="button" className="pop-item" onClick={() => { setAndSave(new Set(board.groups.map((g) => g.org.id))); close(); }}>Collapse all</button>
                </>
              )}
              {!wide && <SortOptions sort={sort} setSort={setSort} />}
            </>
          )}
        </PopMenu>
        <PopMenu label="More actions" icon={<Icons.more />}>
          {(close) => (
            <>
              <button type="button" className="pop-item" onClick={() => { close(); openPanel('project'); }}>New project</button>
              <button type="button" className="pop-item" onClick={() => { close(); openPanel('org'); }}>New organization</button>
              {inviteOrgs.length > 0 && <button type="button" className="pop-item" onClick={() => { close(); openPanel('invite'); }}>Invite people</button>}
            </>
          )}
        </PopMenu>
      </header>
      <div className="page-body page-body-wide proj-body">
        {showSearch && (
          <label className="board-search" id="board-search">
            <span className="sr-only">Search organizations, projects, tasks and people</span>
            <input type="search" className="field" placeholder="Search projects and tasks" autoFocus={searchOpen && !searching} value={query}
              onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') { setQuery(''); setSearchOpen(false); } }} />
          </label>
        )}
        {(includeDone || (!wide && (sort.key !== DEFAULT_SORT.key || sort.dir !== DEFAULT_SORT.dir))) && (
          <div className="view-flags">
            {includeDone && (
              <button type="button" className="flag-chip" onClick={() => setIncludeDone(false)} aria-label="Showing done and archived. Hide them">
                Showing done &amp; archived <Icons.close />
              </button>
            )}
            {!wide && (sort.key !== DEFAULT_SORT.key || sort.dir !== DEFAULT_SORT.dir) && (
              <button type="button" className="flag-chip" onClick={() => setSort(DEFAULT_SORT)} aria-label={`Sorted by ${COLUMN_NAME[sort.key]}. Reset sorting`}>
                Sorted: {BOARD_COLUMNS.find((c) => c.key === sort.key)?.short} {sort.dir === 'asc' ? '↑' : '↓'} <Icons.close />
              </button>
            )}
          </div>
        )}
        {/* Close only if this panel is still the open one: the save can finish after another was opened. */}
        {panel === 'org' && <NewOrgForm onDone={() => setPanel((p) => (p === 'org' ? null : p))} onCancel={() => setPanel(null)} />}
        {panel === 'project' && <NewProjectForm orgs={orgs} defaultOrgId={currentOrg?.id} onCancel={() => setPanel(null)} />}
        {panel === 'invite' && <InvitePicker orgs={inviteOrgs} onCancel={() => setPanel(null)} />}

        <p className={searching ? 'muted-sm' : 'sr-only'} aria-live="polite">
          {counts}{searching && ` matching “${query.trim()}”`}
        </p>

        {searching && !board.groups.length ? (
          <p className="empty">
            Nothing matches “{query.trim()}”.{' '}
            <button type="button" className="textlink" onClick={() => setQuery('')}>Clear search</button>
          </p>
        ) : wide ? <TableBoard {...shared} /> : <ListBoard {...shared} />}
      </div>
    </>
  );
}
