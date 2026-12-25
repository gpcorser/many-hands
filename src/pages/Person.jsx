import { useState } from 'react';
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useData } from '../lib/data.jsx';
import { useAction } from '../lib/errors.js';
import { personView } from '../lib/today.js';
import { otherSharedOrgs, personOrgContext } from '../lib/people.js';
import { displayPhone, phoneDigits, phoneHref } from '../lib/phone.js';
import { openConversation } from '../lib/chat.js';
import { PageBar } from '../components/Layout.jsx';
import { TaskList } from '../components/cards.jsx';
import { ErrorNote, InfoTip, OrgName, firstName } from '../components/ui.jsx';

export function DetailRows({ member }) {
  const email = typeof member.email === 'string' ? member.email.trim() : '';
  const hasPhone = phoneDigits(member.phone).length === 10;
  return (
    <div className="detail-rows">
      <div><span>Name</span><span>{member.name}</span></div>
      <div>
        <span>Email</span>
        {email ? <a href={`mailto:${email}`}>{email}</a> : <span className="muted">Not provided</span>}
      </div>
      <div>
        <span>Phone</span>
        {hasPhone ? <a href={phoneHref(member.phone)}>{displayPhone(member.phone)}</a> : <span className="muted">{member.phone || 'Not provided'}</span>}
      </div>
    </div>
  );
}

// Other organizations we share, as short labels. Tapping one shows its full name (hover tooltips
// don't exist on touch screens); screen readers get the full name either way.
function AlsoIn({ orgs }) {
  const [shown, setShown] = useState(null);
  return (
    <div className="org-chips">
      <span className="muted-sm" id="also-in">Also in</span>
      <ul className="chip-list" aria-labelledby="also-in">
        {orgs.map((o) => {
          const hasShort = o.label !== o.name;
          const open = shown === o.id;
          return (
            <li key={o.id}>
              {hasShort ? (
                <button type="button" className="org-chip" title={o.name} aria-expanded={open}
                  aria-label={`${o.label}: ${o.name}`} onClick={() => setShown(open ? null : o.id)}>
                  {o.label}{open && <span className="org-chip-full" aria-hidden="true">· {o.name}</span>}
                </button>
              ) : <span className="org-chip">{o.name}</span>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function Block({ id, title, tasks, empty }) {
  return (
    <section aria-labelledby={id} className="today-section">
      <h2 id={id} className="section-title">{title}{tasks.length > 0 && <span className="count">{tasks.length}</span>}</h2>
      <TaskList tasks={tasks} empty={empty} />
    </section>
  );
}

/**
 * Another person, as far as I'm allowed to see: their card from an organization we share, and tasks
 * in the organizations I belong to. Their personal lists and other organizations never reach this device.
 */
export default function Person() {
  const { memberId } = useParams();
  const { uid, personById, orgById, tasks, currentOrg } = useData();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { busy, error, run } = useAction();
  if (memberId === uid) return <Navigate to="/me" replace />;
  const person = personById.get(memberId);

  if (!person) {
    return (
      <>
        <PageBar title="Member not found" back={{ to: '/people', label: 'Members' }} />
        <div className="page-body page-tight">
          <p className="muted">You can only see members who share an organization with you.</p>
        </div>
      </>
    );
  }

  const first = firstName(person.name);
  const email = typeof person.email === 'string' ? person.email.trim() : '';
  const hasPhone = phoneDigits(person.phone).length === 10;
  const view = personView(tasks, uid, memberId);
  // person.orgIds are organizations we both belong to (that's how this card is visible at all).
  const context = personOrgContext(person, orgById, { requestedOrgId: params.get('org'), currentOrgId: currentOrg?.id });
  const others = otherSharedOrgs(person, orgById, context?.id);
  const message = () => run(async () => navigate(`/messages/${await openConversation(uid, memberId, context?.id || person.orgIds[0])}`));

  return (
    <>
      <PageBar title={person.name} back={{ to: '/people', label: 'Members' }} sub={context ? <>In <OrgName>{context.name}</OrgName></> : null} />
      <div className="page-body page-tight">
        {others.length > 0 && <AlsoIn orgs={others} />}
        <div className="contact-actions" role="group" aria-label={`Contact ${person.name}`}>
          <button type="button" className="pill pill-sm" onClick={message} disabled={busy}>{busy ? 'Opening…' : 'Message'}</button>
          {hasPhone && <a className="pill pill-sm pill-plain" href={phoneHref(person.phone)}>Call</a>}
          {email && <a className="pill pill-sm pill-plain" href={`mailto:${email}`}>Email</a>}
          <InfoTip label="Which tasks are shown"
            text={`Only tasks in your organizations are shown here. ${first}'s personal list and other organizations stay private.`} />
        </div>
        <ErrorNote>{error}</ErrorNote>
        {view.waiting.length > 0 && <Block id="h-waiting" title="Waiting" tasks={view.waiting} />}
        <Block id="h-to-them" title={`I asked ${first} to do`} tasks={view.iAssignedThem} empty={`You haven't assigned ${first} any open tasks.`} />
        <Block id="h-to-me" title={`${first} asked me to do`} tasks={view.theyAssignedMe} empty={`${first} hasn't assigned you any open tasks.`} />
        <Block id="h-theirs" title={`All of ${first}'s open tasks`} tasks={view.assignedToThem} empty={`${first} has no open tasks you can see.`} />
        <Block id="h-recent" title="Recently updated" tasks={view.recent} empty="No recent activity you can see." />
        <details className="more-details">
          <summary className="textlink">Contact details</summary>
          <div className="more-details-body"><DetailRows member={person} /></div>
        </details>
      </div>
    </>
  );
}
