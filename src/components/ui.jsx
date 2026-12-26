import { useEffect, useId, useRef, useState } from 'react';
import { formatDue, isOverdue, todayISO } from '../lib/dates.js';
import { PHONE_PATTERN, PHONE_PLACEHOLDER, formatPhone } from '../lib/phone.js';
import { PRIORITY, PROJECT_STATUS, TASK_STATUS } from '../lib/model.js';
import { TASK_CATEGORIES, categoryOf } from '../lib/categories.js';
import { setDirty } from '../lib/unsaved.js';
import { friendlyError as friendlyErrorText } from '../lib/errors.js';

export { TASK_STATUS };

export const firstName = (name = '') => name.trim().split(/\s+/)[0];

export function formatWhen(timestamp) {
  const date = timestamp?.toDate?.();
  if (!date) return 'Just now';
  const time = date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(date).setHours(0, 0, 0, 0)) / 86400000);
  if (days === 0) return `Today, ${time}`;
  if (days === 1) return `Yesterday, ${time}`;
  return `${date.toLocaleDateString([], { month: 'short', day: 'numeric' })}, ${time}`;
}

const svgProps = {
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  'aria-hidden': true,
};

export const Icons = {
  plus: (p) => (<svg width="22" height="22" strokeWidth="2.2" {...svgProps} {...p}><path d="M12 5v14M5 12h14" /></svg>),
  check: (p) => (<svg width="20" height="20" strokeWidth="2.4" {...svgProps} {...p}><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>),
  today: (p) => (<svg width="24" height="24" strokeWidth="1.8" {...svgProps} {...p}><circle cx="12" cy="12" r="4" /><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" /></svg>),
  tasks: (p) => (<svg width="24" height="24" strokeWidth="1.8" {...svgProps} {...p}><path d="M4 6.5l1.8 1.8L9 5" /><path d="M4 12.5l1.8 1.8L9 11" /><path d="M4 18.5l1.8 1.8L9 17" /><path d="M12 7h8M12 13h8M12 19h8" /></svg>),
  projects: (p) => (<svg width="24" height="24" strokeWidth="1.8" {...svgProps} {...p}><path d="M3.5 7.5a2 2 0 0 1 2-2h4l2 2.5h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z" /></svg>),
  home: (p) => (<svg width="24" height="24" strokeWidth="1.8" {...svgProps} {...p}><path d="M3 11l9-7 9 7" /><path d="M5 10v10h14V10" /></svg>),
  issues: (p) => (<svg width="24" height="24" strokeWidth="1.8" {...svgProps} {...p}><rect x="4" y="4" width="16" height="16" rx="3" /><path d="M8 9h8" /><path d="M8 13h8" /><path d="M8 17h5" /></svg>),
  members: (p) => (<svg width="24" height="24" strokeWidth="1.8" {...svgProps} {...p}><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c1-3.5 3.6-5.5 6.5-5.5s5.5 2 6.5 5.5" /><circle cx="17" cy="9" r="2.5" /><path d="M16.5 14.6c2.4.3 4.2 2 5 5.4" /></svg>),
  messages: (p) => (<svg width="24" height="24" strokeWidth="1.8" {...svgProps} {...p}><path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5H6l-3 2v-6a7.5 7.5 0 1 1 17-3.5Z" /><path d="M8 11h8M8 14.5h5" /></svg>),
  calendar: (p) => (<svg width="24" height="24" strokeWidth="1.8" {...svgProps} {...p}><rect x="3.5" y="5" width="17" height="15.5" rx="3" /><path d="M3.5 10h17" /><path d="M8 3v4" /><path d="M16 3v4" /></svg>),
  chevronLeft: (p) => (<svg width="16" height="16" strokeWidth="2.2" {...svgProps} {...p}><path d="M15 6l-6 6 6 6" /></svg>),
  invite: (p) => (<svg width="22" height="22" strokeWidth="2" {...svgProps} {...p}><circle cx="10" cy="8" r="3.5" /><path d="M3.5 20c1-3.5 3.6-5.5 6.5-5.5 1.6 0 3 .5 4.2 1.4" /><path d="M18.5 13v7M15 16.5h7" /></svg>),
  me: (p) => (<svg width="24" height="24" strokeWidth="1.8" {...svgProps} {...p}><circle cx="12" cy="8" r="4" /><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" /></svg>),
  search: (p) => (<svg width="22" height="22" strokeWidth="2" {...svgProps} {...p}><circle cx="10.5" cy="10.5" r="6.5" /><path d="M15.5 15.5L20 20" /></svg>),
  more: (p) => (<svg width="22" height="22" strokeWidth="2.6" {...svgProps} {...p}><path d="M5 12h.01M12 12h.01M19 12h.01" /></svg>),
  sliders: (p) => (<svg width="22" height="22" strokeWidth="2" {...svgProps} {...p}><path d="M4 7h10M18 7h2M4 17h4M12 17h8" /><circle cx="16" cy="7" r="2" /><circle cx="10" cy="17" r="2" /></svg>),
  info: (p) => (<svg width="20" height="20" strokeWidth="2" {...svgProps} {...p}><circle cx="12" cy="12" r="9" /><path d="M12 11v5.5" /><path d="M12 7.5h.01" strokeWidth="2.8" /></svg>),
  expandAll: (p) => (<svg width="20" height="20" strokeWidth="2" {...svgProps} {...p}><path d="M7 9l5 5 5-5" /><path d="M7 4.5l5 5 5-5" opacity="0.5" /><path d="M5 19.5h14" /></svg>),
  collapseAll: (p) => (<svg width="20" height="20" strokeWidth="2" {...svgProps} {...p}><path d="M7 15l5-5 5 5" /><path d="M7 19.5l5-5 5 5" opacity="0.5" /><path d="M5 4.5h14" /></svg>),
  chevronDown: (p) => (<svg width="14" height="14" strokeWidth="2.4" {...svgProps} {...p}><path d="M6 9l6 6 6-6" /></svg>),
  close: (p) => (<svg width="16" height="16" strokeWidth="2.2" {...svgProps} {...p}><path d="M6 6l12 12M18 6L6 18" /></svg>),
  chevron: (p) => (<svg width="16" height="16" strokeWidth="2.2" {...svgProps} {...p}><path d="M9 6l6 6-6 6" /></svg>),
  lock: (p) => (<svg width="14" height="14" strokeWidth="2" {...svgProps} {...p}><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></svg>),
  admin: (p) => (<svg width="24" height="24" strokeWidth="1.8" {...svgProps} {...p}><path d="M12 3l7 3v5c0 4.5-3 8.2-7 10-4-1.8-7-5.5-7-10V6z" /><path d="M9 12l2 2 4-4" /></svg>),
  moon: (p) => (<svg width="24" height="24" strokeWidth="1.8" {...svgProps} {...p}><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" /></svg>),
  sun: (p) => (<svg width="24" height="24" strokeWidth="1.8" {...svgProps} {...p}><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></svg>),
  edit: (p) => (<svg width="20" height="20" strokeWidth="2" {...svgProps} {...p}><path d="M4 20h4L19 9l-4-4L4 16z" /><path d="M13.5 6.5l4 4" /></svg>),
  trash: (p) => (<svg width="20" height="20" strokeWidth="2" {...svgProps} {...p}><path d="M4 7h16" /><path d="M10 11v6M14 11v6" /><path d="M6 7l1 13h10l1-13" /><path d="M9 7V4h6v3" /></svg>),
  offline: (p) => (<svg width="16" height="16" strokeWidth="2" {...svgProps} {...p}><path d="M3 3l18 18" /><path d="M8.5 16.5a5 5 0 0 1 7 0" /><path d="M5 12.5a10 10 0 0 1 5-2.7" /><path d="M19 12.5a10 10 0 0 0-3-2" /><circle cx="12" cy="20" r="0.5" /></svg>),
};

// The app icon (docs/brand/many-hands-icon.png, resized into public/icons). Decorative: the name is beside it.
const LOGO_SRC = `${import.meta.env.BASE_URL}icons/icon-192.png`;

export function Logo({ size = 26 }) {
  return (
    <span className="logo" style={{ width: size, height: size, borderRadius: size / 3.2 }} aria-hidden="true">
      <img src={LOGO_SRC} alt="" width={size} height={size} />
    </span>
  );
}

// Five color pairs, defined per theme in theme.css (--avatar-N-bg / --avatar-N-fg).
const AVATAR_TONES = 5;

// Initials in a colored circle; with `src`, the photo instead. A photo that fails to load (deleted, replaced,
// refused, offline) falls back to the initials. Decorative: the person's name is always next to it.
export function Avatar({ id = '', name = '', size = 36, src = null }) {
  const initials = name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase()).join('') || '?';
  const hash = [...id].reduce((sum, ch) => sum + ch.charCodeAt(0), 0);
  const [broken, setBroken] = useState(null);
  const showPhoto = src && broken !== src;
  return (
    <span
      className={`avatar avatar-tone-${hash % AVATAR_TONES}${showPhoto ? ' has-photo' : ''}`}
      aria-hidden="true"
      style={{ width: size, height: size, fontSize: Math.round(size * 0.36) }}
    >
      {showPhoto ? <img src={src} alt="" width={size} height={size} loading="lazy" decoding="async" onError={() => setBroken(src)} /> : initials}
    </span>
  );
}

const HEALTH_TONE = { Covered: 'covered', Thin: 'thin', 'At risk': 'risk', Orphaned: 'orphan', Unclaimed: 'open' };

function HealthGlyph({ label }) {
  const common = { width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true };
  if (label === 'Covered') return <svg {...common}><circle cx="12" cy="12" r="9" /><path d="M8 12.5l2.5 2.5L16 9.5" /></svg>;
  if (label === 'Thin') return <svg {...common}><circle cx="12" cy="12" r="9" /><path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor" /></svg>;
  if (label === 'At risk') return <svg {...common}><path d="M12 4l9 16H3z" /><path d="M12 10v4" /><path d="M12 17v.01" /></svg>;
  if (label === 'Orphaned') return <svg {...common}><circle cx="12" cy="12" r="9" /><path d="M8 12h8" /></svg>;
  return <svg {...common} strokeDasharray="3.2 3"><circle cx="12" cy="12" r="9" /></svg>;
}

// Always carries the label as text, so the meaning never depends on color alone.
export function HealthBadge({ label }) {
  return (
    <span className={`badge badge-icon tone-${HEALTH_TONE[label]}`}>
      <HealthGlyph label={label} />
      {label}
    </span>
  );
}

const STATUS_TONE = { todo: 'todo', waiting: 'thin', delegated: 'open', done: 'covered', active: 'open', archived: 'todo' };

/**
 * A task's category (pass task: To Do, Waiting, Delegated or Done; legacy In progress reads To Do), a board
 * row's category key, or a project's status (Active, Archived).
 */
export function StatusBadge({ status, task }) {
  const key = task ? categoryOf(task) : status === 'doing' ? 'todo' : status;
  return (
    <span className={`badge tone-${STATUS_TONE[key] || 'todo'}`}>{TASK_CATEGORIES[key] || PROJECT_STATUS[key] || key}</span>
  );
}

// Only "High" is shown on lists; normal and low stay quiet so the list isn't noisy.
export function PriorityBadge({ priority, always = false }) {
  if (!always && priority !== 'high') return null;
  return <span className={`badge ${priority === 'high' ? 'tone-risk' : 'tone-todo'}`}>{PRIORITY[priority] || 'Normal'} priority</span>;
}

export function FollowUpBadge({ item }) {
  if (!item.followUpDate || item.status === 'done') return null;
  const due = item.followUpDate <= todayISO();
  return <span className={`badge ${due ? 'tone-thin' : 'tone-todo'}`}>Follow up {formatDue(item.followUpDate)}</span>;
}

// The text says "Overdue", so the warning never depends on color alone.
// Takes a task or a project.
export function DueBadge({ item }) {
  if (!item.dueDate) return null;
  const when = formatDue(item.dueDate);
  return isOverdue(item)
    ? <span className="badge badge-due tone-risk">Overdue · {when}</span>
    : <span className="badge badge-due tone-todo">Due {when}</span>;
}

export function LockNote({ children }) {
  return (
    <span className="lock">
      <Icons.lock />
      {children}
    </span>
  );
}

export function ErrorNote({ children }) {
  if (!children) return null;
  return <div role="alert" className="error-note">{children}</div>;
}

export function Loading() {
  return <div className="loading" role="status">Loading…</div>;
}

// Password field with a Show/Hide button, so people can check what they typed before submitting.
export function PasswordInput({ label = 'Password', hint, autoComplete, ...inputProps }) {
  const id = useId();
  const hintId = useId();
  const [shown, setShown] = useState(false);
  return (
    <div className="lbl">
      <label htmlFor={id}>{label}</label>
      <div className="pw-wrap">
        <input
          id={id}
          className="field"
          type={shown ? 'text' : 'password'}
          autoComplete={autoComplete}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          aria-describedby={hint ? hintId : undefined}
          {...inputProps}
        />
        <button
          type="button"
          className="pw-toggle"
          aria-controls={id}
          aria-pressed={shown}
          aria-label={shown ? 'Hide password' : 'Show password'}
          onClick={() => setShown(!shown)}
        >
          {shown ? 'Hide' : 'Show'}
        </button>
      </div>
      {hint && <span id={hintId} className="hint">{hint}</span>}
    </div>
  );
}

// Phone field that formats as you type and stops at 10 digits.
export function PhoneInput({ value, onChange, label = 'Phone' }) {
  return (
    <label className="lbl">{label}
      <input
        className="field"
        type="tel"
        inputMode="tel"
        autoComplete="tel"
        required
        maxLength={14}
        placeholder={PHONE_PLACEHOLDER}
        pattern={PHONE_PATTERN}
        title={`Enter a 10-digit phone number, like ${PHONE_PLACEHOLDER}`}
        value={value}
        onChange={(e) => onChange(formatPhone(e.target.value))}
      />
      <span className="hint">10-digit US number.</span>
    </label>
  );
}

// Real radio inputs, so arrow keys and focus work for free.
// hideLabel keeps the group's name for screen readers when the tabs speak for themselves.
export function Segmented({ label, name, options, value, onChange, disabled, hideLabel = false }) {
  const id = useId();
  return (
    <div className="seg-wrap">
      <span id={id} className={hideLabel ? 'sr-only' : 'field-label'}>{label}</span>
      <div role="radiogroup" aria-labelledby={id} className="seg seg-flow">
        {Object.entries(options).map(([key, text]) => (
          <label key={key} className={`seg-item${value === key ? ' is-on' : ''}`}>
            <input type="radio" name={name} value={key} checked={value === key} disabled={disabled} onChange={() => onChange(key)} />
            <span>{text}</span>
          </label>
        ))}
      </div>
    </div>
  );
}

// Asks once more before anything is deleted or thrown away.
// autoFocusCancel moves focus to the safe choice when the question appears, so keyboard
// and screen reader users land on it and an accidental Enter doesn't destroy anything.
export function ConfirmRow({ question, onConfirm, onCancel, busy, confirmLabel = 'Delete', cancelLabel = 'Keep it', autoFocusCancel = false }) {
  const cancelRef = useRef(null);
  useEffect(() => {
    if (autoFocusCancel) cancelRef.current?.focus();
  }, [autoFocusCancel]);

  return (
    <div role="alertdialog" aria-label={question} className="confirm">
      <span className="confirm-q">{question}</span>
      <div className="confirm-actions">
        <button type="button" className="pill pill-danger pill-sm" onClick={onConfirm} disabled={busy}>{confirmLabel}</button>
        <button ref={cancelRef} type="button" className="pill pill-plain pill-sm" onClick={onCancel} disabled={busy}>{cancelLabel}</button>
      </div>
    </div>
  );
}

/**
 * Confirms a deletion (or another removal) in a dialog: it names the item and its type, says what actually
 * happens, and offers Cancel (focused first, so Enter never destroys anything) and a clearly marked
 * destructive button. Cancel and Escape change nothing. onConfirm runs only after the destructive button;
 * if it fails the dialog stays open and shows the error, so the person can retry or cancel.
 * onDone runs after onConfirm succeeds (normally to close the dialog).
 */
export function ConfirmDialog({ title, confirmLabel = 'Delete', danger = true, onConfirm, onCancel, onDone, children }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const cancelRef = useRef(null);
  useEffect(() => { cancelRef.current?.focus(); }, []);
  const confirm = async () => {
    setBusy(true);
    setError('');
    try {
      await onConfirm();
      setBusy(false);
      (onDone || onCancel)();
    } catch (e) {
      console.error(e);
      setBusy(false);
      setError(e?.friendly || friendlyErrorText(e));
    }
  };
  return (
    <Modal title={title} variant="confirm" bar={false} onClose={() => { if (!busy) onCancel(); }}>
      <div className="confirm-dialog" role="alertdialog" aria-label={title}>
        <h2 className="confirm-title">{title}</h2>
        <div className="confirm-body">{children}</div>
        <ErrorNote>{error}</ErrorNote>
        <div className="confirm-buttons">
          <button ref={cancelRef} type="button" className="pill pill-plain" disabled={busy} onClick={onCancel}>Cancel</button>
          <button type="button" className={danger ? 'pill pill-danger' : 'pill'} disabled={busy} onClick={confirm}>{busy ? 'Working…' : confirmLabel}</button>
        </div>
      </div>
    </Modal>
  );
}

// Native <dialog>. Two kinds:
// - A transient dialog (Add task, confirmations): modal, with focus trap, Esc and backdrop from the browser.
//   CSS makes it a full-screen page under 900px, and a centered card at 900px and up.
// - page: a screen that has its own address (task details, Edit profile). It opens non-modally and leaves
//   the bottom navigation (sidebar on desktop) visible and usable; Esc and Back still close it.
// bar={false}: no top bar (no close button and no title there). The screen's own heading names the dialog
// (title is then its accessible name) and its own buttons close it, such as Save and Cancel on Edit task.
export function Modal({ title, variant = 'form', closeLabel = 'Cancel', onClose, page = false, bar = true, children }) {
  const ref = useRef(null);
  const unmounting = useRef(false);
  const titleId = useId();
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    const dialog = ref.current;
    unmounting.current = false;
    if (!dialog.open) {
      if (page) dialog.show();
      else dialog.showModal();
    }
    // The page underneath doesn't scroll behind a page panel, and is inert (one title, nothing hidden to tab
    // into). The navigation stays live: it's outside <main>.
    const under = page ? [...(document.querySelector('main.content')?.children || [])].filter((el) => !el.contains(dialog)) : [];
    if (page) {
      document.documentElement.classList.add('has-page-panel');
      under.forEach((el) => el.setAttribute('inert', ''));
      (dialog.querySelector('.modal-close') || dialog.querySelector('h1'))?.focus({ preventScroll: true });
    }
    return () => {
      unmounting.current = true;
      if (page) {
        document.documentElement.classList.remove('has-page-panel');
        under.forEach((el) => el.removeAttribute('inert'));
      }
      dialog.close();
    };
  }, [page]);

  return (
    <dialog
      ref={ref}
      className={`modal modal-${variant}${page ? ' modal-page' : ''}${bar ? '' : ' modal-nobar'}`}
      aria-labelledby={bar ? titleId : undefined}
      aria-label={bar ? undefined : title}
      onKeyDown={page ? (e) => {
        // A non-modal dialog gets no cancel event: Esc is handled here (but not when a menu or tip took it).
        if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); closeRef.current(); }
      } : undefined}
      onCancel={(e) => {
        e.preventDefault();
        if (e.target === ref.current) onClose();
      }}
      onClose={(e) => {
        // Chrome ignores preventDefault on a second Esc with no click or keypress in between,
        // and closes the dialog itself. Reopen it and let onClose decide, so a form's
        // "Discard changes?" check can't be skipped by pressing Esc twice.
        const dialog = ref.current;
        if (unmounting.current || e.target !== dialog || dialog.open) return;
        if (page) dialog.show();
        else dialog.showModal();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
    >
      <div className="modal-inner">
        {bar && (
          <header className="modal-bar">
            <button type="button" className="modal-close" onClick={onClose}>{closeLabel}</button>
            <span id={titleId} className="modal-title">{title}</span>
            <span className="modal-spacer" aria-hidden="true" />
          </header>
        )}
        {children}
      </div>
    </dialog>
  );
}

/** Marks this screen as having unsaved changes while `isDirty` is true (see src/lib/unsaved.js). */
export function useUnsaved(isDirty) {
  const key = useId();
  useEffect(() => {
    setDirty(key, isDirty);
    return () => setDirty(key, false);
  }, [key, isDirty]);
}

/**
 * A date that may be left empty, with an explicit Clear button (the native picker's own clear control
 * isn't offered on every phone). Clearing sets '' here; the form saves that as null.
 */
export function DateField({ label, value, onChange, name, optional = false }) {
  const id = useId();
  return (
    <div className="lbl">
      <label htmlFor={id}>{label}{optional && <span className="muted-sm"> (optional)</span>}</label>
      <span className="date-wrap">
        <input id={id} name={name} className="field" type="date" value={value} onChange={(e) => onChange(e.target.value)} />
        {value && (
          <button type="button" className="date-clear" onClick={() => onChange('')} aria-label={`Clear ${label.toLowerCase()}`}>
            Clear
          </button>
        )}
      </span>
    </div>
  );
}

export function FormHead({ title, subtitle }) {
  return (
    <div className="form-head">
      <h1>{title}</h1>
      {subtitle && <p>{subtitle}</p>}
    </div>
  );
}

// An on/off switch. role="switch" so screen readers announce it as on or off.
export function Switch({ label, on, onToggle }) {
  return (
    <button type="button" role="switch" aria-checked={on} className="theme-toggle" onClick={onToggle}>
      <span>{label}</span>
      <span className="switch" aria-hidden="true" />
    </button>
  );
}
export const ThemeSwitch = ({ dark, onToggle }) => <Switch label="Dark mode" on={dark} onToggle={onToggle} />;

// Entity names: organizations are blue, projects orange (tokens --org-fg / --project-fg in theme.css),
// wherever they are named. The words around them ("In", "Project:") keep saying what they are, so
// colour is never the only cue.
export function OrgName({ children, className = '', ...rest }) {
  return <span className={`ent-org${className ? ` ${className}` : ''}`} {...rest}>{children}</span>;
}
export function ProjectName({ children, className = '', ...rest }) {
  return <span className={`ent-project${className ? ` ${className}` : ''}`} {...rest}>{children}</span>;
}

/**
 * A small pop-over menu behind one button (disclosure pattern: Tab moves through the items, Escape or
 * a tap outside closes it and returns focus to the button). `children(close)` renders the items.
 */
// buttonLabel: the button's accessible name when it also shows text (it must contain that text).
// textClass colors the visible text; iconAfter puts the icon after it (a ▾ for switchers).
export function PopMenu({ label, icon, text, align = 'end', className = '', buttonLabel, textClass = '', iconAfter = false, children }) {
  const [open, setOpen] = useState(false);
  const wrap = useRef(null);
  const button = useRef(null);
  const panelId = useId();
  useEffect(() => {
    if (!open) return undefined;
    const outside = (e) => { if (!wrap.current?.contains(e.target)) setOpen(false); };
    const key = (e) => { if (e.key === 'Escape') { setOpen(false); button.current?.focus(); } };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', key);
    // Keyboard users land on the first item.
    wrap.current?.querySelector('.pop-panel button, .pop-panel input, .pop-panel a')?.focus();
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', key);
    };
  }, [open]);
  const close = () => { setOpen(false); button.current?.focus(); };
  return (
    <div className={`pop${className ? ` ${className}` : ''}`} ref={wrap}
      onBlur={(e) => { if (open && e.relatedTarget && !wrap.current?.contains(e.relatedTarget)) setOpen(false); }}>
      <button ref={button} type="button" className={`icon-btn${text ? ' has-text' : ''}`} aria-expanded={open} aria-controls={panelId}
        aria-label={text ? buttonLabel : label} onClick={() => setOpen((o) => !o)}>
        {!iconAfter && icon}{text && <span className={textClass || undefined}>{text}</span>}{iconAfter && icon}
      </button>
      {open && (
        <div id={panelId} className={`pop-panel pop-${align}`} role="group" aria-label={label}>
          {children(close)}
        </div>
      )}
    </div>
  );
}

/**
 * Optional help behind a small "i" button, instead of a paragraph that's always on screen.
 * Usage: <InfoTip label="About member visibility" text="…">{(button) => <h2>Members {button}</h2>}</InfoTip>
 * Tap, click, Enter or Space opens it; tapping again, Escape or Close closes it and returns focus.
 * The text is the button's accessible description even while closed, so screen readers always have it.
 */
export function InfoTip({ label, text, children }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const button = useRef(null);
  const close = () => { setOpen(false); button.current?.focus(); };
  const btn = (
    <button ref={button} type="button" className={`info-btn${open ? ' is-on' : ''}`} aria-label={label} aria-expanded={open}
      aria-controls={id} aria-describedby={`${id}-text`} onClick={() => setOpen((o) => !o)}
      onKeyDown={(e) => { if (e.key === 'Escape' && open) { e.stopPropagation(); setOpen(false); } }}>
      <Icons.info />
    </button>
  );
  return (
    <>
      {children ? children(btn) : btn}
      <div id={id} className="info-panel" hidden={!open} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } }}>
        <div id={`${id}-text`} className="info-text">{text}</div>
        <button type="button" className="info-close" onClick={close} aria-label={`Close: ${label}`}><Icons.close /></button>
      </div>
    </>
  );
}
