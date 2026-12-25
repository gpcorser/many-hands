import { useEffect, useLayoutEffect, useRef } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { confirmLeave } from '../lib/unsaved.js';
import { useAuth } from '../lib/auth.jsx';
import { useData, useOnline } from '../lib/data.jsx';
import { useTheme } from '../lib/theme.jsx';
import { orgCompactName, orgFullName } from '../lib/model.js';
import AssistantMount from '../assistant/index.jsx';
import { Avatar, Icons, Loading, Logo, PopMenu } from './ui.jsx';
import PersonAvatar from './PersonAvatar.jsx';
import { StatusUndoBar } from './StatusUndo.jsx';
import { badgeText, messagesLinkLabel } from '../lib/chat-contract.js';
import { startVisit } from '../lib/board.js';

// Phones get six tabs. Calendar is one tap away from Today and My tasks; desktops list it too.
const LINKS = [
  { to: '/', label: 'Today', icon: Icons.today, end: true },
  { to: '/tasks', label: 'My tasks', icon: Icons.tasks },
  { to: '/projects', label: 'Projects', icon: Icons.projects },
  { to: '/people', label: 'People', icon: Icons.members },
  { to: '/calendar', label: 'Calendar', icon: Icons.calendar, desktopOnly: true },
  { to: '/messages', label: 'Messages', icon: Icons.messages },
  { to: '/me', label: 'Me', icon: Icons.me },
];
const ADMIN_LINK = { to: '/admin', label: 'Admin', icon: Icons.admin, desktopOnly: true };
// Screens whose view lasts one visit: choosing them in the navigation starts a fresh visit (see board.js).
const VISIT_SCOPE = { '/': 'today', '/tasks': 'mytasks', '/projects': 'projects', '/people': 'people' };

// One <nav>: a bottom bar under 900px, a left sidebar from 900px up.
export default function Layout() {
  const { member, isAdmin } = useAuth();
  const { dark, toggle } = useTheme();
  const links = isAdmin ? [...LINKS, ADMIN_LINK] : LINKS;
  const phoneCount = links.filter((l) => !l.desktopOnly).length;
  const { loading: loadingNow, updating, unreadCount } = useData();
  // Block the screen only for the first load. An organization added later (a new one, or Personal
  // created on the fly) loads in the background instead of remounting the page the person is on.
  const loadedOnce = useRef(false);
  if (!loadingNow) loadedOnce.current = true;
  const loading = loadingNow && !loadedOnce.current;
  // Conversations with unread incoming messages, or marked unread (see chat-contract.js).
  const unread = unreadCount;
  const online = useOnline();
  const { pathname } = useLocation();

  // Scroll to the top on a new page, but not when a task opens over the current one.
  const page = pathname.startsWith('/task/') ? null : pathname.replace(/\/(edit|new)$/, '');
  useEffect(() => {
    if (page === null) return;
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [page]);

  return (
    <div className="shell">
      <aside className="sidebar">
        <NavLink to="/" className="brand" onClick={(e) => { if (!confirmLeave()) e.preventDefault(); else startVisit('today'); }}>
          <Logo size={30} />
          Many Hands
        </NavLink>
        <nav aria-label="Main" className="nav-links" style={{ '--nav-count': phoneCount }}>
          {links.map(({ to, label, icon: Icon, end, desktopOnly }) => {
            const badge = to === '/messages' ? badgeText(unread) : null;
            return (
              <NavLink key={to} to={to} end={end} className={`nav-link${desktopOnly ? ' desktop-only' : ''}`}
                aria-label={to === '/messages' ? messagesLinkLabel(unread) : undefined}
                onClick={(e) => {
                  // A form with unsaved changes (task details, Edit profile) asks first.
                  if (!confirmLeave()) { e.preventDefault(); return; }
                  if (VISIT_SCOPE[to]) startVisit(VISIT_SCOPE[to]);
                }}>
                <Icon />
                {label}
                {badge && <span className="nav-badge" aria-hidden="true">{badge}</span>}
              </NavLink>
            );
          })}
        </nav>
        <button type="button" className="sidebar-theme" role="switch" aria-checked={dark} onClick={toggle}>
          {dark ? <Icons.sun /> : <Icons.moon />}
          {dark ? 'Light mode' : 'Dark mode'}
        </button>
        {member && (
          <NavLink to="/me" className="sidebar-me" onClick={(e) => { if (!confirmLeave()) e.preventDefault(); }}>
            <PersonAvatar uid={member.id} name={member.name} size={32} />
            <span>{member.name}</span>
          </NavLink>
        )}
      </aside>
      <main className="content">
        {!online && (
          <div role="status" className="offline-pill">
            <Icons.offline />
            You're offline. What you've already seen is saved on this device.
          </div>
        )}
        {updating ? <Updating /> : loading ? <Loading /> : <Outlet />}
        <StatusUndoBar />
      </main>
      {!loading && <AssistantMount />}
    </div>
  );
}

// Shown when this version of the app is newer than the database's security rules (during a release).
function Updating() {
  return (
    <section className="page-head" role="status">
      <h1 className="page-title">Many Hands is being updated.</h1>
      <p className="muted">Your tasks are safe. Please try again in a few minutes.</p>
      <button type="button" className="pill" onClick={() => window.location.reload()}>Try again</button>
    </section>
  );
}

/** Is there an earlier entry in this app's own history? (React Router keeps an index in history.state.) */
export const canGoBack = () => (globalThis.history?.state?.idx ?? 0) > 0;

/**
 * A Back link. With app history it goes back one step (so scroll and state come back, like the
 * browser's Back); entered directly, it goes to `to`, a sensible screen in the app, never another site.
 * Unsaved changes are confirmed first. The bottom navigation stays: this only changes the route.
 */
export function BackLink({ to, label, className = 'bar-back' }) {
  const navigate = useNavigate();
  return (
    <Link to={to} className={className} aria-label={`Back to ${label}`} onClick={(e) => {
      if (!confirmLeave()) { e.preventDefault(); return; }
      if (canGoBack()) { e.preventDefault(); navigate(-1); }
    }}>
      <Icons.chevronLeft width="22" height="22" />
      <span className="bar-back-label" aria-hidden="true">{label}</span>
    </Link>
  );
}

/**
 * The one bar at the top of every screen: back arrow (detail screens), the page's only <h1>, an optional
 * short context line, and actions. Sticky on phones, where its right end is kept free for the assistant
 * button; part of the page on desktop.
 * @param {{ title, titleClass?, back?: { to, label }, sub?, wide?, children? }} props
 */
export function PageBar({ title, titleClass = '', back, sub, wide = false, children }) {
  // Its height (it can wrap onto two lines) is published as --page-bar-h, so a list's sticky toolbar
  // sits right under it on phones instead of under or over it.
  const ref = useRef(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const root = document.documentElement;
    const publish = () => root.style.setProperty('--page-bar-h', `${Math.ceil(el.getBoundingClientRect().height)}px`);
    publish();
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(publish) : null;
    observer?.observe(el);
    return () => observer?.disconnect();
  }, []);
  return (
    <header ref={ref} className={`page-bar${wide ? ' page-bar-wide' : ''}`}>
      {back && <BackLink to={back.to} label={back.label} />}
      <div className="bar-head">
        <h1 className={`bar-title${titleClass ? ` ${titleClass}` : ''}`}>{title}</h1>
        {sub && <span className="bar-sub">{sub}</span>}
      </div>
      {children && <div className="bar-actions">{children}</div>}
    </header>
  );
}

// A compact organization switcher: the current organization's short label in blue, opening a list.
// Shown only when there's a choice to make.
export function OrgSwitcher() {
  const { orgs, currentOrg, setCurrentOrgId } = useData();
  if (orgs.length < 2 || !currentOrg) return null;
  const compact = orgCompactName(currentOrg);
  return (
    <PopMenu className="org-switch" label="Switch organization" text={compact} textClass="ent-org trunc-inline" iconAfter
      icon={<Icons.chevronDown />} buttonLabel={`${compact}: switch organization`}>
      {(close) => orgs.map((o) => (
        <button key={o.id} type="button" className="pop-item" aria-current={o.id === currentOrg.id ? 'true' : undefined}
          onClick={() => { setCurrentOrgId(o.id); close(); }}>
          <span className="ent-org pop-item-text">{orgFullName(o)}</span>
          {o.id === currentOrg.id && <Icons.check width="18" height="18" />}
        </button>
      ))}
    </PopMenu>
  );
}
