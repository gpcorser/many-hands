import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { db } from '../firebase.js';
import { useAuth } from '../lib/auth.jsx';
import { useData } from '../lib/data.jsx';
import { useAction } from '../lib/errors.js';
import { PROJECT_LABEL_HELP, SHORT_LABEL_HELP, SHORT_LABEL_MAX, orgFullName, personalOrgId, personalTasksProjectId, shortLabelProblem } from '../lib/model.js';
import {
  BOARD_COLUMNS, DEFAULT_SORT, ariaSort, buildBoard, collapsedView, nextSort, openChecker, plural, readVisit, searchClosedFor,
  toggled, viewFor, visibleRows, writeVisit,
} from '../lib/board.js';
import { DEFAULT_CATEGORY, TASK_CATEGORIES, filterByCategory, includeDoneState } from '../lib/categories.js';
import { createOrganization } from '../services/orgs.js';
import { createProject, ensurePersonalTasks } from '../services/projects.js';
import { TaskLink } from '../components/cards.jsx';
import { CategoryBar, Due, IncludeDone, ListToolbar, OrgLine, ProjectLine, ToolCheck, TreeList, TreeTools } from '../components/TaskTree.jsx';
import FlatBoard from '../components/FlatBoard.jsx';
import { InvitePanel, invitableOrgs } from '../components/Invite.jsx';
import { useDisplay } from '../lib/display.jsx';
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

/** The optional short label field shared by organizations and projects (same format, not unique). */
export function ShortLabelField({ value, onChange, idPrefix, example = 'ALNO', help = SHORT_LABEL_HELP }) {
  const problem = shortLabelProblem(value);
  return (
    <div className="lbl">
      <span className="lbl-row">
        <label htmlFor={`${idPrefix}-label`}>Short label <span className="muted-sm">(optional)</span></label>
        <InfoTip label="Short label format" text={`${help} One word, up to ${SHORT_LABEL_MAX} letters or digits.`} />
      </span>
      <input id={`${idPrefix}-label`} className="field field-label-input" maxLength={SHORT_LABEL_MAX} placeholder={`e.g. ${example}`}
        autoCapitalize="characters" autoComplete="off" spellCheck={false}
        aria-describedby={problem ? `${idPrefix}-label-err` : undefined}
        aria-invalid={problem ? 'true' : undefined}
        value={value} onChange={(e) => onChange(e.target.value)} />
      {problem && <span id={`${idPrefix}-label-err`} className="field-error" role="alert">{problem}</span>}
    </div>
  );
}

/** Organization name plus the optional short label. Used here and on the organization page. */
export function OrgFields({ name, setName, label, setLabel, idPrefix }) {
  return (
    <>
      <label className="lbl" htmlFor={`${idPrefix}-name`}>Organization name
        <input id={`${idPrefix}-name`} className="field" required maxLength={80} placeholder="e.g. Alano Club"
          value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <ShortLabelField value={label} onChange={setLabel} idPrefix={idPrefix} />
    </>
  );
}

export function NewOrgForm({ onDone, onCancel }) {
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

export function NewProjectForm({ orgs, defaultOrgId, onCancel }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [orgId, setOrgId] = useState(defaultOrgId || orgs[0]?.id || '');
  const [name, setName] = useState('');
  const [label, setLabel] = useState('');
  const { busy, error, run } = useAction();
  const uid = useId();
  const bad = Boolean(shortLabelProblem(label));
  return (
    <form className="inline-create" aria-label="New project" onSubmit={(e) => {
      e.preventDefault();
      if (bad) return;
      run(async () => navigate(`/projects/${await createProject(db, user.uid, orgId, { name, shortLabel: label })}`));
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
      <ShortLabelField value={label} onChange={setLabel} idPrefix={`${uid}-p`} example="SPRING" help={PROJECT_LABEL_HELP} />
      <ErrorNote>{error}</ErrorNote>
      <div className="row-gap">
        <button type="submit" className="pill" disabled={busy || !name.trim() || !orgId || bad}>{busy ? 'Creating…' : 'Create project'}</button>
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

// What an empty project says, for the category shown. Open keeps its earlier wording.
const emptyText = (category, includeDone) => {
  if (category === 'open') return includeDone ? 'No tasks' : 'No active tasks';
  if (category === 'delegated') return includeDone ? 'No delegated tasks' : 'No open delegated tasks';
  return `No ${TASK_CATEGORIES[category].toLowerCase()} tasks`;
};

// Desktop: one table, rows indented by level. The column headings sort the tasks inside each project.
const TABLE_COLUMNS = BOARD_COLUMNS.filter((c) => c.level === 'task');
function TreeTable({ board, isOpen, toggle, stateOf, searching, empty, sort, setSort }) {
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
      body.push(<tr key={`e:${r.id}`} className="tr-task"><td colSpan={4} className="c-name tree-empty">{empty}</td></tr>);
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

// What a visit to Projects starts with: fully collapsed, Open, no done tasks or archived projects. Entering
// from the navigation always starts here; coming back from a project or task restores the visit
// (src/lib/board.js, readVisit / startVisit).
const FRESH = () => ({
  view: collapsedView(), category: DEFAULT_CATEGORY, includeDone: false, showArchived: false, sort: DEFAULT_SORT, scrollY: 0,
});

export default function Projects() {
  const { uid, orgs, projects, tasks, nameOf, orgLoadState, currentOrg, can } = useData();
  const { tight } = useDisplay();
  const wide = useMatches(TABLE_QUERY);
  const [panel, setPanel] = useState(null); // 'org' | 'project' | 'invite' | null
  const [query, setQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [visit, setVisit] = useState(() => ({ ...FRESH(), ...readVisit('projects', uid) }));
  const { view, category, includeDone, showArchived, sort } = visit;
  const update = (patch) => setVisit((v) => ({ ...v, ...patch }));
  // Search keeps its own temporary open/closed state and never writes the view, so closing the search
  // brings back exactly the expansion the person had.
  const [searchClosed, setSearchClosed] = useState(() => new Set());
  const searching = Boolean(query.trim());
  useEffect(() => { if (!searching) setSearchClosed(new Set()); }, [searching]);

  // Remember this visit (in memory, for this account) so Back from a project or task restores it.
  useEffect(() => { writeVisit('projects', uid, { view, category, includeDone, showArchived, sort }); }, [uid, view, category, includeDone, showArchived, sort]);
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

  // Include done and Include archived are independent: either can be on without the other. The category
  // picks the tasks (src/lib/categories.js); every project is still listed, as before.
  const withDone = includeDoneState(category, includeDone).effective;
  const board = useMemo(
    () => buildBoard({
      orgs, projects, tasks: filterByCategory(tasks, category, uid, { includeDone }), personName: nameOf,
      includeDone: true, includeArchived: showArchived, query, sort,
    }),
    [orgs, projects, tasks, category, uid, includeDone, nameOf, showArchived, query, sort],
  );
  const mayInvite = invitableOrgs(orgs, can).length > 0;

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
  // One level, everything, or back to organization rows. During a search only the search's own state changes.
  const onAction = (action) => (searching ? setSearchClosed(searchClosedFor(action, board)) : update({ view: viewFor(action, board) }));
  // Tight display is flat: no expansion button there.
  const expand = tight ? null : { board, isOpen, onAction };
  const empty = emptyText(category, withDone);

  const shared = { board, isOpen, toggle, stateOf: orgLoadState, searching, empty, sort, setSort: (next) => update({ sort: next }) };
  const openPanel = (name) => setPanel(panel === name ? null : name);
  const showSearch = searchOpen || searching;
  const closeSearch = () => { setQuery(''); setSearchOpen(false); };
  const counts = `${plural(board.groups.length, 'organization')} · ${plural(board.projectCount, 'project')} · ${plural(board.taskCount, 'task')}`;
  const states = orgs.map((o) => orgLoadState(o.id));
  const loadingAny = states.includes('loading');
  const failedAny = states.includes('failed');
  const resetKey = `${query}|${category}|${withDone}|${showArchived}|${sort.key}${sort.dir}`;

  // Right under the search field: loading, error, "No results", or the result count.
  let status = null;
  if (searching) {
    if (!board.groups.length && loadingAny) status = <p className="search-status" role="status">Loading…</p>;
    else if (!board.groups.length) {
      status = (
        <p className="search-status" role="status">
          No results for “{query.trim()}”{category !== 'open' ? ` in ${TASK_CATEGORIES[category]}` : ''}{!withDone || !showArchived ? ` (${[!withDone && 'done tasks', !showArchived && 'archived projects'].filter(Boolean).join(' and ')} not included)` : ''}.{' '}
          <button type="button" className="textlink" onClick={() => setQuery('')}>Clear search</button>
        </p>
      );
    } else {
      status = (
        <p className="search-status" role="status">
          {counts} match{loadingAny && ' · still loading'}{failedAny && ' · some organizations couldn’t be searched'}
        </p>
      );
    }
  }

  return (
    <>
      {/* One compact bar: the page's only heading, then search and secondary actions. */}
      <PageBar title={showSearch ? 'Projects › Search' : 'Projects'} wide>
        <button type="button" className={`icon-btn${showSearch ? ' is-on' : ''}`} aria-expanded={showSearch} aria-controls="board-search"
          aria-label={showSearch ? 'Close search' : 'Search projects and tasks'} onClick={() => (showSearch ? closeSearch() : setSearchOpen(true))}>
          {showSearch ? <Icons.close width="22" height="22" /> : <Icons.search />}
        </button>
        <PopMenu label="More actions" icon={<Icons.more />}>
          {(close) => (
            <>
              <button type="button" className="pop-item" onClick={() => { close(); openPanel('project'); }}>New project</button>
              <button type="button" className="pop-item" onClick={() => { close(); openPanel('org'); }}>New organization</button>
              {mayInvite && <button type="button" className="pop-item" onClick={() => { close(); openPanel('invite'); }}>Invite member</button>}
            </>
          )}
        </PopMenu>
      </PageBar>
      <div className="page-body page-body-wide proj-body">
        {/* The sticky toolbar: categories, then the expansion button, Include done and Include archived. */}
        <ListToolbar>
          <CategoryBar name="projects-view" value={category} onChange={(next) => update({ category: next })} />
          <TreeTools label="Filters" expand={expand && board.groups.length ? expand : null}>
            <IncludeDone category={category} checked={includeDone} onChange={(v) => update({ includeDone: v })} />
            <ToolCheck label="Include archived" checked={showArchived} onChange={(v) => update({ showArchived: v })} />
          </TreeTools>
        </ListToolbar>
        {showSearch && (
          <div className="board-search" id="board-search" role="search">
            <label className="sr-only" htmlFor="board-search-field">Search organizations, projects, tasks and people</label>
            <input id="board-search-field" type="search" className="field field-compact" placeholder="Search projects and tasks" autoFocus={searchOpen && !searching} value={query}
              onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') closeSearch(); }} />
          </div>
        )}
        {status}
        {/* Close only if this panel is still the open one: the save can finish after another was opened. */}
        {panel === 'org' && <NewOrgForm onDone={() => setPanel((p) => (p === 'org' ? null : p))} onCancel={() => setPanel(null)} />}
        {panel === 'project' && <NewProjectForm orgs={orgs} defaultOrgId={currentOrg?.id} onCancel={() => setPanel(null)} />}
        {panel === 'invite' && <InvitePanel defaultOrgId={currentOrg?.id} onCancel={() => setPanel(null)} />}

        {!searching && <p className="sr-only" aria-live="polite">{counts}</p>}

        {searching && !board.groups.length ? null : tight ? (
          <>
            {orgs.filter((o) => orgLoadState(o.id) !== 'ready').map((o) => (
              <p key={o.id} className={`board-note${orgLoadState(o.id) === 'failed' ? ' board-note-error' : ''}`} role="status">
                <span className="ent-org">{orgFullName(o)}</span>: {orgLoadState(o.id) === 'failed' ? 'couldn’t load its projects and tasks.' : 'loading projects and tasks…'}
              </p>
            ))}
            <FlatBoard board={board} label="Projects and tasks" withEmpty sort={sort} setSort={(next) => update({ sort: next })}
              emptyText={empty} resetKey={resetKey} />
          </>
        ) : wide ? <TreeTable {...shared} /> : (
          <TreeList {...shared} label="Organizations, projects and tasks" emptyText={empty}
            notice={(g, state) => (state !== 'ready' || !g.projects.length ? <OrgNotice state={state} group={g} searching={searching} /> : null)} />
        )}
      </div>
    </>
  );
}
