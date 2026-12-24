// Deliberate status changes with Undo. One provider for the whole app, so a change made from a list
// row or from the task panel can be undone from either place. Undo only goes through when nobody has
// changed the task since (services/tasks.js undoStatusChange), so it never overwrites a newer change.
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { db } from '../firebase.js';
import { useData } from '../lib/data.jsx';
import { friendlyError } from '../lib/errors.js';
import { TASK_STATUS } from '../lib/model.js';
import { TASK_CATEGORIES, categoryPressed, statusForCategory } from '../lib/categories.js';
import { setStatus, undoStatusChange } from '../services/tasks.js';

const StatusUndoContext = createContext(null);
export const useStatusChange = () => useContext(StatusUndoContext);

const SHOW_FOR_MS = 15000;

export function StatusUndoProvider({ children }) {
  const { uid } = useData();
  // { taskId, title, from, to, at } | { title, message } after an undo, or null.
  const [last, setLast] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const timer = useRef(null);
  const held = useRef(false);

  const clearTimer = () => clearTimeout(timer.current);
  const dismiss = useCallback(() => { clearTimer(); setLast(null); setError(''); }, []);
  const schedule = useCallback(() => {
    clearTimer();
    timer.current = setTimeout(() => { if (!held.current) { setLast(null); setError(''); } }, SHOW_FOR_MS);
  }, []);
  useEffect(() => clearTimer, []);

  /** Changes a task's status. Throws like any service call; the caller shows the error. */
  const changeStatus = useCallback(async (task, to) => {
    setBusy(true);
    try {
      const change = await setStatus(db, uid, task, to);
      if (change) {
        setError('');
        setLast({ ...change, title: task.title });
        schedule();
      }
      return change;
    } finally {
      setBusy(false);
    }
  }, [uid, schedule]);

  const undo = useCallback(async () => {
    if (!last?.to) return;
    setBusy(true);
    setError('');
    try {
      await undoStatusChange(db, uid, last);
      setLast({ title: last.title, message: `Undone. “${last.title}” is ${TASK_STATUS[last.from]} again.` });
      schedule();
    } catch (e) {
      console.error(e);
      setError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  }, [last, uid, schedule]);

  const value = { last, busy, error, changeStatus, undo, dismiss, hold: (on) => { held.current = on; if (!on) schedule(); } };
  return <StatusUndoContext.Provider value={value}>{children}</StatusUndoContext.Provider>;
}

/**
 * The "Marked Done · Undo" bar. `inline` renders it inside the task panel (the panel is a modal
 * dialog, so the page behind it can't be used); otherwise it floats above the navigation.
 */
export function StatusUndoBar({ inline = false, taskId }) {
  const ctx = useStatusChange();
  if (!ctx?.last) return null;
  const { last, busy, error, undo, dismiss, hold } = ctx;
  if (taskId && last.taskId && last.taskId !== taskId) return null;
  return (
    <div className={`undo-bar${inline ? ' is-inline' : ''}`} role="status"
      onFocus={() => hold(true)} onBlur={() => hold(false)} onMouseEnter={() => hold(true)} onMouseLeave={() => hold(false)}>
      <span className="undo-text">
        {last.message || <>“{last.title}”: {TASK_STATUS[last.from]} → <strong>{TASK_STATUS[last.to]}</strong></>}
        {error && <span className="undo-error"> {error}</span>}
      </span>
      {last.to && !error && <button type="button" className="pill pill-sm" disabled={busy} onClick={undo}>{busy ? 'Undoing…' : 'Undo'}</button>}
      <button type="button" className="textlink small" onClick={dismiss} aria-label="Dismiss">Close</button>
    </div>
  );
}

/**
 * The task's category control: Open | Waiting | Delegated | Done, the same words as the lists. Buttons (not
 * radio buttons), so arrow keys and scrolling can never change a task by accident: each change is one
 * deliberate tap, with Undo.
 * - Open is pressed for To do and In progress. Tapping it reopens a Waiting or Done task as To do; on a task
 *   that is already open it changes nothing (In progress stays In progress).
 * - Waiting and Done set those statuses.
 * - Delegated is not a status: it is pressed when the signed-in person assigned this unfinished task to someone
 *   else, alongside the task's status. Tapping it never writes a status; it calls onDelegate, which hands over
 *   to the existing Responsible picker (project managers) or explains who can delegate.
 */
export function StatusPicker({ task, uid, disabled = false, onError, onDelegate }) {
  const { changeStatus, busy } = useStatusChange();
  const pressed = categoryPressed(task, uid);
  const tone = (key) => (key === 'open' ? (task.status === 'doing' ? 'doing' : 'todo') : key);
  return (
    <div className="status-picker" role="group" aria-label="Status">
      <span className="field-label" aria-hidden="true">Status</span>
      <div className="status-options">
        {Object.entries(TASK_CATEGORIES).map(([key, label]) => {
          const on = pressed[key];
          const delegate = key === 'delegated';
          return (
            <button key={key} type="button" className={`status-option status-${tone(key)} cat-${key}${on ? ' is-on' : ''}`}
              aria-pressed={on} disabled={disabled || (busy && !delegate)}
              onClick={() => {
                if (delegate) { onDelegate?.(); return; }
                const to = statusForCategory(task, key);
                if (to) changeStatus(task, to).catch((e) => { console.error(e); onError?.(friendlyError(e)); });
              }}>
              {label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
