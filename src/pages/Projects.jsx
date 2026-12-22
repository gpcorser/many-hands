import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { db } from '../firebase.js';
import { useAuth } from '../lib/auth.jsx';
import { useData } from '../lib/data.jsx';
import { useAction } from '../lib/errors.js';
import { canInvite } from '../lib/permissions.js';
import { SHORT_LABEL_HELP, SHORT_LABEL_MAX, orgFullName, personalOrgId, personalTasksProjectId, shortLabelProblem } from '../lib/model.js';
import {
  BOARD_COLUMNS, DEFAULT_SORT, allClosedDuringSearch, ariaSort, buildBoard, collapsedView, entryView, expandedView, nextSort,
  openChecker, plural, readVisit, toggled, visibleRows, writeVisit,
} from '../lib/board.js';
import { createOrganization } from '../services/orgs.js';
import { createProject, ensurePersonalTasks } from '../services/projects.js';
import { TaskLink } from '../components/cards.jsx';
import { Due, OrgLine, ProjectLine, TreeList, TreeTools } from '../components/TaskTree.jsx';
import { ErrorNote, Icons, InfoTip, PopMenu, StatusBadge } from '../components/ui.jsx';
import { PageBar } from '../components/Layout.jsx';

// Phones get indented two-line rows; from this width up the four-column tree table is readable.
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
      <div className="lbl">
        <span className="lbl-row">
          <label htmlFor={`${idPrefix}-label`}>Short label <span className="muted-sm">(optional)</span></label>
          <InfoTip label="Short label format" text={`${SHORT_LABEL_HELP} One word, up to ${SHORT_LABEL_MAX} letters or digits.`} />
        </span>
        <input id={`${idPrefix}-label`} className="field field-label-input" maxLength={SHORT_LABEL_MAX} placeholder="e.g. ALNO"
          autoCapitalize="characters" autoComplete="off" spellCheck={false}
          aria-describedby={problem ? `${idPrefix}-label-err` : undefined}
          aria-invalid={problem ? 'true' : undefined}
          value={label} onChange={(e) => setLabel(e.target.value)} />
        {problem && <span id={`${idPrefix}-label-err`} className="field-error" role="alert">{problem}</span>}
      </div>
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
      <div className="form-title">New organization
        <InfoTip label="About new organizations" text="For a club, association or team. You'll be its owner and can invite members. Every member sees all of its projects and tasks." />
      </div>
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
      <div className="lbl">
        <span className="lbl-row">
          <label htmlFor={`${uid}-name`}>Project name</label>
          <InfoTip label="About new projects" text="You'll manage it. Everyone in the organization can see it; you choose who works on it." />
        </span>
        <input id={`${uid}-name`} className="field" autoFocus required maxLength={120} placeholder="e.g. Spring clean-up" value={name} onChange={(e) => setName(e.target.value)} />
      </div>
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
        <label htmlFor="invite-org">Invite a member to</label>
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
  const { orgById, projectById, currentOrg, setCurrentOrgId } = useData();
  const navigate = useNavigate();
  const { busy, error, run } = useAction();
  const [orgOpen, setOrgOpen] = useState(false);
  const [projectOpen, setProjectOpen] = useState(false);

  // The private list is the Personal workspace's default project: the same one the global Add task uses.
  const startPersonal = () => run(async () => {
    const { orgId, projectId } = await ensurePersonalTasks(db, user.uid, card, {
      org: orgById.has(personalOrgId(user.uid)), project: projectById.has(personalTasksProjectId(user.uid)),
    });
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
        <p className="muted">Ask an organization owner or administrator to invite the email you signed up with, then check your invitations.</p>
        <Link to="/invites" className="textlink">Check invitations<Icons.chevron /></Link>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ the tree
const SortArrow = ({ dir }) => (
  <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" className="sort-arrow" fill="none" stroke="currentColor" strokeWidth="1.8">
    {dir === 'asc' ? <path d="M3 7.5L6 4.5l3 3" /> : dir === 'desc' ? <path d="M3 4.5l3 3 3-3" /> : <path d="M3 5l3-2.5L9 5M3 7l3 2.5L9 7" opacity="0.45" />}
  </svg>
);
const COLUMN_NAME = { task: 'task', person: 'person', status: 'status', due: 'due date' };
const sortDescription = (sort, key) => (sort.key === key
  ? `Sorted by ${COLUMN_NAME[key]}, ${sort.dir === 'asc' ? 'ascending' : 'descending'}. Activate to sort ${sort.dir === 'asc' ? 'descending' : 'ascending'}.`
  : `Sort by ${COLUMN_NAME[key]}.`);

function OrgNotice({ state, group, searching }) {
  if (state === 'loading') return <p className="board-note" role="status">Loading projects and tasks…</p>;
  if (state === 'failed') {
    return (
      <p className="board-note board-note-error" role="alert">
        Couldn't load this organization's projects and tasks.{' '}
        <button type="button" className="textlink" onClick={() => window.location.reload()}>Try again</button>
      </p>
    );
  }
  if (!group.projects.length) return <p className="board-note">{searching ? 'No matches here.' : 'No projects yet.'}</p>;
  return null;
}

const emptyText = (includeDone) => (includeDone ? 'No tasks' : 'No active tasks');

// Desktop: one table, rows indented by level. The column headings sort the tasks inside each project.
const TABLE_COLUMNS = BOARD_COLUMNS.filter((c) => c.level === 'task');
function TreeTable({ board, isOpen, toggle, stateOf, searching, includeDone, sort, setSort }) {
  const rows = visibleRows(board, isOpen);
  const body = [];
  for (const r of rows) {
    if (r.kind === 'org') {
      const state = stateOf(r.id);
      body.push(
        <tr key={`o:${r.id}`} className="tr-org">
          <th scope="colgroup" colSpan={4}><div className="tree-row tree-org"><OrgLine group={r.group} open={r.open} onToggle={() => toggle('org', r.id)} state={state} /></div></th>
        </tr>,
      );
      if (r.open && (state !== 'ready' || !r.group.projects.length)) {
        body.push(<tr key={`n:${r.id}`}><td colSpan={4} className="td-note"><OrgNotice state={state} group={r.group} searching={searching} /></td></tr>);
      }
    } else if (stateOf(r.group.org.id) !== 'ready') {
      continue;
    } else if (r.kind === 'project') {
      body.push(
        <tr key={`p:${r.id}`} className="tr-project">
          <td colSpan={4}><div className="tree-row tree-project"><ProjectLine item={r.item} open={r.open} onToggle={() => toggle('project', r.id)} /></div></td>
        </tr>,
      );
    } else if (r.kind === 'empty') {
      body.push(<tr key={`e:${r.id}`} className="tr-task"><td colSpan={4} className="c-name tree-empty">{emptyText(includeDone)}</td></tr>);
    } else {
      const row = r.row;
      body.push(
        <tr key={`t:${r.id}`} className={`tr-task${row.statusKey === 'done' ? ' is-done' : ''}`}>
          <td className="c-name"><TaskLink task={row.task} className="board-link board-task">{row.title}</TaskLink></td>
          <td className={row.task.assigneeId ? '' : 'muted-sm'}>{row.person}</td>
          <td><StatusBadge status={row.statusKey} /></td>
          <td>{row.due ? <Due row={row} /> : <span className="muted-sm" aria-label="No due date">—</span>}</td>
        </tr>,
      );
    }
  }
  return (
    <table className="tree-table">
      <caption className="sr-only">Organizations, their projects, and each project's tasks. Column headings sort the tasks within each project.</caption>
      <colgroup><col className="c-name" /><col className="c-person" /><col className="c-status" /><col className="c-due" /></colgroup>
      <thead>
        <tr>
          {TABLE_COLUMNS.map((c) => (
            <th key={c.key} scope="col" aria-sort={ariaSort(sort, c.key)}>
              <button type="button" className={`sort-btn${sort.key === c.key ? ' is-on' : ''}`} onClick={() => setSort(nextSort(sort, c.key))}
                aria-label={`${c.label}. ${sortDescription(sort, c.key)}`}>
                {c.label}<SortArrow dir={sort.key === c.key ? sort.dir : null} />
              </button>
            </th>
          ))}
        </tr>
      </thead>
      <tbody>{body}</tbody>
    </table>
  );
}

// What a visit to Projects starts with. Entering from the navigation always starts here; coming back from
// a project or task restores the visit (src/lib/board.js, readVisit / startVisit).
const FRESH = () => ({ view: entryView(), includeDone: false, showArchived: false, sort: DEFAULT_SORT, scrollY: 0 });

export default function Projects() {
  const { uid, orgs, projects, tasks, nameOf, orgLoadState, currentOrg, can } = useData();
  const wide = useMatches(TABLE_QUERY);
  const [panel, setPanel] = useState(null); // 'org' | 'project' | 'invite' | null
  const [query, setQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [visit, setVisit] = useState(() => ({ ...FRESH(), ...readVisit('projects', uid) }));
  const { view, includeDone, showArchived, sort } = visit;
  const update = (patch) => setVisit((v) => ({ ...v, ...patch }));
  // Search keeps its own temporary open/closed state and never writes the view.
  const [searchClosed, setSearchClosed] = useState(() => new Set());
  const searching = Boolean(query.trim());
  useEffect(() => { if (!searching) setSearchClosed(new Set()); }, [searching]);

  // Remember this visit (in memory, for this account) so Back from a project or task restores it.
  useEffect(() => { writeVisit('projects', uid, { view, includeDone, showArchived, sort }); }, [uid, view, includeDone, showArchived, sort]);
  useEffect(() => {
    let frame = 0;
    const onScroll = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => writeVisit('projects', uid, { scrollY: window.scrollY }));
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => { cancelAnimationFrame(frame); window.removeEventListener('scroll', onScroll); };
  }, [uid]);
  // Restore the scroll position after the layout's own scroll-to-top for a new page.
  const restored = useRef(false);
  useEffect(() => {
    if (restored.current) return undefined;
    restored.current = true;
    const y = visit.scrollY;
    if (!y) return undefined;
    const frame = requestAnimationFrame(() => window.scrollTo({ top: y, behavior: 'instant' }));
    return () => cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Tapping Projects in the navigation while already here starts a new visit too.
  useEffect(() => {
    const onVisit = (e) => {
      if (e.detail !== 'projects') return;
      setVisit(FRESH());
      setQuery('');
      setSearchOpen(false);
      setPanel(null);
    };
    window.addEventListener('mh-visit', onVisit);
    return () => window.removeEventListener('mh-visit', onVisit);
  }, []);

  const board = useMemo(
    () => buildBoard({ orgs, projects, tasks, personName: nameOf, includeDone, includeArchived: showArchived, query, sort }),
    [orgs, projects, tasks, nameOf, includeDone, showArchived, query, sort],
  );
  const inviteOrgs = orgs.filter((o) => canInvite(can, o));

  if (!orgs.length) {
    return (
      <>
        <PageBar title="Projects" />
        <GetStarted />
      </>
    );
  }

  const isOpen = openChecker({ view, searching, searchClosed });
  const toggle = (kind, id) => {
    if (!searching) { update({ view: toggled(view, kind, id) }); return; }
    const key = `${kind}:${id}`;
    setSearchClosed((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };
  const expandAll = () => (searching ? setSearchClosed(new Set()) : update({ view: expandedView(board) }));
  const collapseAll = () => (searching ? setSearchClosed(allClosedDuringSearch(board)) : update({ view: collapsedView(board) }));

  const shared = { board, isOpen, toggle, stateOf: orgLoadState, searching, includeDone, sort, setSort: (next) => update({ sort: next }) };
  const openPanel = (name) => setPanel(panel === name ? null : name);
  const showSearch = searchOpen || searching;
  const counts = `${plural(board.groups.length, 'organization')} · ${plural(board.projectCount, 'project')} · ${plural(board.taskCount, 'task')}`;

  return (
    <>
      {/* One compact bar: the page's only heading, then search and secondary actions. */}
      <PageBar title="Projects" wide>
        <button type="button" className={`icon-btn${showSearch ? ' is-on' : ''}`} aria-expanded={showSearch} aria-controls="board-search"
          aria-label="Search projects and tasks" onClick={() => {
            if (showSearch && searching) { setQuery(''); setSearchOpen(false); } else setSearchOpen(!showSearch);
          }}>
          <Icons.search />
        </button>
        <PopMenu label="More actions" icon={<Icons.more />}>
          {(close) => (
            <>
              <button type="button" className="pop-item" onClick={() => { close(); openPanel('project'); }}>New project</button>
              <button type="button" className="pop-item" onClick={() => { close(); openPanel('org'); }}>New organization</button>
              {inviteOrgs.length > 0 && <button type="button" className="pop-item" onClick={() => { close(); openPanel('invite'); }}>Invite member</button>}
              <button type="button" className="pop-item"
                onClick={() => { close(); update({ showArchived: !showArchived }); }}>
                {showArchived ? 'Hide archived projects' : 'Show archived projects'}
              </button>
            </>
          )}
        </PopMenu>
      </PageBar>
      <div className="page-body page-body-wide proj-body">
        {showSearch && (
          <label className="board-search" id="board-search">
            <span className="sr-only">Search organizations, projects, tasks and people</span>
            <input type="search" className="field field-compact" placeholder="Search projects and tasks" autoFocus={searchOpen && !searching} value={query}
              onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') { setQuery(''); setSearchOpen(false); } }} />
          </label>
        )}
        <TreeTools onExpand={expandAll} onCollapse={collapseAll}>
          <label className="tool-check">
            <input type="checkbox" checked={includeDone} onChange={(e) => update({ includeDone: e.target.checked })} />
            Include done
          </label>
          {showArchived && (
            <button type="button" className="flag-chip" onClick={() => update({ showArchived: false })} aria-label="Showing archived projects. Hide them">
              Archived <Icons.close />
            </button>
          )}
        </TreeTools>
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
        ) : wide ? <TreeTable {...shared} /> : (
          <TreeList {...shared} label="Organizations, projects and tasks" emptyText={emptyText(includeDone)}
            notice={(g, state) => (state !== 'ready' || !g.projects.length ? <OrgNotice state={state} group={g} searching={searching} /> : null)} />
        )}
      </div>
    </>
  );
}
