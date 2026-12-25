// "Move to organization" (Project settings) and "Finish moving" (an interrupted move). ADR-014.
import { useEffect, useMemo, useState } from 'react';
import { db } from '../firebase.js';
import { useData } from '../lib/data.jsx';
import { useAction } from '../lib/errors.js';
import { orgFullName } from '../lib/model.js';
import { isOrgAdminRole } from '../lib/permissions.js';
import { moveBlocked, moveDestinations, movePlan } from '../lib/transfer.js';
import { finishMove, moveProject, readMoveCounts } from '../services/transfer.js';
import { ensurePersonalTasks } from '../services/projects.js';
import { useAuth } from '../lib/auth.jsx';
import { ErrorNote, InfoTip, OrgName } from './ui.jsx';

// Projects this tab is moving right now, so "Finish moving" doesn't offer to run alongside.
const running = new Set();

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const list = (names) => names.join(', ');

function Progress({ progress }) {
  if (!progress) return null;
  return (
    <p role="status" className="saved-note">
      {progress.total ? `Moving… ${progress.done} of ${progress.total} records` : 'Moving…'}
    </p>
  );
}

function Preview({ plan, choices, setChoices }) {
  const { counts } = plan;
  return (
    <div className="stack-sm move-preview" aria-label="What this move will do">
      <p>
        <strong className="ent-project">{plan.projectName}</strong> moves from <OrgName>{plan.source}</OrgName> to{' '}
        <OrgName>{plan.destination}</OrgName>, with its ids, dates and history unchanged.
      </p>
      <p className="muted-sm">
        {plural(counts.tasks, 'task', 'tasks')} · {plural(counts.comments, 'comment', 'comments')} ·{' '}
        {plural(counts.history, 'history entry', 'history entries')} · {plural(counts.memberships, 'project membership', 'project memberships')}
      </p>
      {plan.intoPersonal ? (
        <p>Your Personal workspace is private: only you will see this project.</p>
      ) : (
        <p><span className="lbl-inline">Gains access:</span> {plan.gain.length ? `${list(plan.gain)} (members of ${plan.destination})` : 'no one new'}</p>
      )}
      <p><span className="lbl-inline">Loses access:</span> {plan.lose.length ? list(plan.lose) : 'no one'}</p>
      {counts.invites > 0 && (
        <p>{plural(counts.invites, 'pending invitation to this project is', 'pending invitations to this project are')} cancelled. An invitation never grants access to the destination; invite members again from <OrgName>{plan.destination}</OrgName> if needed.</p>
      )}
      <p className="muted-sm">No one is invited or added automatically.</p>
      {plan.needs.removeMembers && (
        <label className="check-row">
          <input type="checkbox" checked={choices.removeMembers}
            onChange={(e) => setChoices({ ...choices, removeMembers: e.target.checked })} />
          <span>Remove from the project (not in {plan.destination}): {list(plan.membersOutside.map((m) => m.name))}</span>
        </label>
      )}
      {plan.needs.unassign && (
        <label className="check-row">
          <input type="checkbox" checked={choices.unassign}
            onChange={(e) => setChoices({ ...choices, unassign: e.target.checked })} />
          <span>
            Unassign {plural(plan.tasksToUnassign, 'task', 'tasks')} held by members outside {plan.destination}:{' '}
            {list(plan.assigneesOutside.map((a) => `${a.name} (${a.count})`))}
          </span>
        </label>
      )}
    </div>
  );
}

/** Settings → Move to organization. Shown only to someone allowed to move the project somewhere. */
export function MoveProject({ project }) {
  const { uid, orgs, orgRole, orgById, projectById, directory, roster, tasksIn, nameOf, personById } = useData();
  const { card } = useAuth();
  const destinations = moveDestinations({ uid, orgs, project, orgRole });
  const [toId, setToId] = useState('');
  const [counts, setCounts] = useState(null);
  const [choices, setChoices] = useState({ removeMembers: false, unassign: false });
  const [progress, setProgress] = useState(null);
  const [moved, setMoved] = useState('');
  const load = useAction();
  const move = useAction();
  const to = destinations.find((o) => o.id === toId);
  const from = orgById.get(project.orgId);

  useEffect(() => {
    setCounts(null);
    setChoices({ removeMembers: false, unassign: false });
    if (!toId) return undefined;
    let live = true;
    load.run(async () => {
      const c = await readMoveCounts(db, project);
      if (live) setCounts(c);
    });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [toId, project.id]); // not orgId: it changes as soon as a move starts

  const plan = useMemo(() => {
    if (!to || !counts || !from) return null;
    const me = { uid, name: personById.get(uid)?.name || 'You' };
    return movePlan({
      project,
      from,
      to,
      fromMembers: directory(from.id),
      toMembers: to.kind === 'personal' ? [me] : directory(to.id),
      roster: roster(project.id),
      tasks: tasksIn(project.id),
      counts,
      nameOf,
    });
  }, [to, counts, from, project, uid, personById, directory, roster, tasksIn, nameOf]);

  if (moved) return <p role="status" className="saved-note">Moved to <OrgName>{moved}</OrgName>.</p>;
  if (!move.busy && (!destinations.length || project.moveFrom)) return null;
  const blocked = plan ? moveBlocked(plan, choices) : '';

  const go = () => move.run(async () => {
    setProgress({ done: 0, total: 0 });
    running.add(project.id);
    try {
      if (to.isNew) await ensurePersonalTasks(db, uid, card, { org: false, project: projectById.has(`${to.id}-tasks`) });
      await moveProject(db, uid, { projectId: project.id, from: project.orgId, to: to.id, plan, ...choices, onProgress: setProgress });
      setMoved(orgFullName(to));
    } finally {
      running.delete(project.id);
      setProgress(null);
    }
  });

  return (
    <details className="more-details settings">
      <summary className="textlink">Move to organization</summary>
      <div className="stack-sm more-details-body">
        <div className="sec-head">
          <label className="lbl" htmlFor={`move-to-${project.id}`}>Move the whole project to</label>
          <InfoTip label="About moving a project"
            text="The project moves with all of its tasks, comments, history and memberships. You need to be an owner or administrator of both organizations. Everyone in the destination will be able to see it." />
        </div>
        <select id={`move-to-${project.id}`} className="field select ent-org" value={toId} disabled={move.busy}
          onChange={(e) => setToId(e.target.value)}>
          <option value="">Choose an organization…</option>
          {destinations.map((o) => <option key={o.id} value={o.id}>{orgFullName(o)}{o.isNew ? ' (new)' : ''}</option>)}
        </select>
        {toId && !plan && !load.error && <p className="muted-sm">Checking what moves…</p>}
        <ErrorNote>{load.error}</ErrorNote>
        {plan && <Preview plan={plan} choices={choices} setChoices={setChoices} />}
        {plan && blocked && <p className="muted-sm">{blocked}</p>}
        <Progress progress={progress} />
        <ErrorNote>{move.error}</ErrorNote>
        {plan && (
          <div className="row-gap">
            <button type="button" className="pill pill-sm" disabled={move.busy || Boolean(blocked)} onClick={go}>
              {move.busy ? 'Moving…' : `Move to ${plan.destination}`}
            </button>
          </div>
        )}
      </div>
    </details>
  );
}

/** Shown while project.moveFrom is set: the rest of the records are still on their way. */
export function FinishMove({ project }) {
  const { uid, orgRole, orgById, nameOf } = useData();
  const [choices, setChoices] = useState({ removeMembers: false, unassign: false });
  const [askChoices, setAskChoices] = useState(false);
  const [progress, setProgress] = useState(null);
  const { busy, error, run } = useAction();
  if (!project.moveFrom || (running.has(project.id) && !busy)) return null;
  const source = orgById.get(project.moveFrom);
  const canFinish = isOrgAdminRole(orgRole(project.moveFrom)) && isOrgAdminRole(orgRole(project.orgId));
  const finish = () => run(async () => {
    setProgress({ done: 0, total: 0 });
    try {
      await finishMove(db, uid, { projectId: project.id, from: project.moveFrom, to: project.orgId, ...choices, onProgress: setProgress });
    } catch (e) {
      if (e.code === 'app/move-needs-choice') setAskChoices(true);
      throw e;
    } finally {
      setProgress(null);
    }
  });
  return (
    <div className="note-box stack-sm" role="note" aria-label="Project move not finished">
      <p>
        This project is still moving from <OrgName>{source ? orgFullName(source) : 'its old organization'}</OrgName>{' '}
        (started by {project.moveBy === uid ? 'you' : nameOf(project.moveBy)}). Some tasks or comments may not show here yet.
      </p>
      {canFinish ? (
        <>
          {askChoices && (
            <>
              <label className="check-row">
                <input type="checkbox" checked={choices.removeMembers} onChange={(e) => setChoices({ ...choices, removeMembers: e.target.checked })} />
                <span>Remove project members who aren’t in this organization</span>
              </label>
              <label className="check-row">
                <input type="checkbox" checked={choices.unassign} onChange={(e) => setChoices({ ...choices, unassign: e.target.checked })} />
                <span>Unassign tasks held by members who aren’t in this organization</span>
              </label>
            </>
          )}
          <Progress progress={progress} />
          <ErrorNote>{error}</ErrorNote>
          <div className="row-gap">
            <button type="button" className="pill pill-sm" disabled={busy} onClick={finish}>{busy ? 'Moving…' : 'Finish moving'}</button>
          </div>
        </>
      ) : <p className="muted-sm">An owner or administrator of both organizations can finish it.</p>}
    </div>
  );
}
