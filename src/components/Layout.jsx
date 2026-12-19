import { useEffect } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../lib/auth.jsx';
import { useData, useOnline } from '../lib/data.jsx';
import { useTheme } from '../lib/theme.jsx';
import { orgFullName } from '../lib/model.js';
import AssistantMount from '../assistant/index.jsx';
import { Avatar, Icons, Loading, Logo } from './ui.jsx';
import { StatusUndoBar } from './StatusUndo.jsx';
import { badgeText, messagesLinkLabel } from '../lib/chat-contract.js';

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

// One <nav>: a bottom bar under 900px, a left sidebar from 900px up.
export default function Layout() {
  const { member, isAdmin } = useAuth();
  const { dark, toggle } = useTheme();
  const links = isAdmin ? [...LINKS, ADMIN_LINK] : LINKS;
  const phoneCount = links.filter((l) => !l.desktopOnly).length;
  const { loading, updating, unreadCount } = useData();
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
        <NavLink to="/" className="brand">
          <Logo size={30} />
          Many Hands
        </NavLink>
        <nav aria-label="Main" className="nav-links" style={{ '--nav-count': phoneCount }}>
          {links.map(({ to, label, icon: Icon, end, desktopOnly }) => {
            const badge = to === '/messages' ? badgeText(unread) : null;
            return (
              <NavLink key={to} to={to} end={end} className={`nav-link${desktopOnly ? ' desktop-only' : ''}`}
                aria-label={to === '/messages' ? messagesLinkLabel(unread) : undefined}>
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
          <NavLink to="/me" className="sidebar-me">
            <Avatar id={member.id} name={member.name} size={32} />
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

// The small centered title bar at the top of each mobile screen.
export function TopBar({ children }) {
  return <header className="topbar">{children}</header>;
}

// A compact page heading: no oversized hero, so the work starts near the top of a phone screen.
export function PageHead({ eyebrow, title, titleClass = '', className = '', children }) {
  return (
    <section className={`page-head${className ? ` ${className}` : ''}`}>
      {eyebrow && <p className="eyebrow">{eyebrow}</p>}
      <h1 className={`page-title${titleClass ? ` ${titleClass}` : ''}`}>{title}</h1>
      {children}
    </section>
  );
}

// Shown only when there's a choice to make.
export function OrgSwitcher() {
  const { orgs, currentOrg, setCurrentOrgId } = useData();
  if (orgs.length < 2 || !currentOrg) return null;
  return (
    <label className="org-switch">
      <span className="sr-only">Organization</span>
      <select className="field select ent-org" value={currentOrg.id} onChange={(e) => setCurrentOrgId(e.target.value)} aria-label="Organization">
        {orgs.map((o) => <option key={o.id} value={o.id}>{orgFullName(o)}</option>)}
      </select>
    </label>
  );
}
