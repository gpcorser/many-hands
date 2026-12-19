import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useData } from '../lib/data.jsx';
import { useAction } from '../lib/errors.js';
import { personView } from '../lib/today.js';
import { otherSharedOrgs, personOrgContext } from '../lib/people.js';
import { displayPhone, phoneDigits, phoneHref } from '../lib/phone.js';
import { openConversation } from '../lib/chat.js';
import { PageHead, TopBar } from '../components/Layout.jsx';
import { TaskList } from '../components/cards.jsx';
import { Avatar, ErrorNote, Icons, firstName } from '../components/ui.jsx';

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
        <TopBar><Link to="/people" className="topbar-back">‹ People</Link></TopBar>
        <PageHead title="Person not found.">
          <p className="muted">You can only see people who share an organization with you.</p>
          <Link to="/people" className="textlink">Back to people<Icons.chevron /></Link>
        </PageHead>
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
      <TopBar>
        <Link to="/people" className="topbar-back">‹ People</Link>
        <span className="topbar-title">{person.name}</span>
      </TopBar>
      <PageHead eyebrow={context ? `In ${context.name}` : null} title={person.name}>
        {others.length > 0 && (
          <div className="org-chips">
            <span className="muted-sm" id="also-in">Also in</span>
            <ul className="chip-list" aria-labelledby="also-in">
              {others.map((o) => (
                <li key={o.id}><span className="org-chip" title={o.name}>{o.label}{o.label !== o.name && <span className="sr-only"> ({o.name})</span>}</span></li>
              ))}
            </ul>
          </div>
        )}
        <div className="contact-actions" role="group" aria-label={`Contact ${person.name}`}>
          <button type="button" className="pill pill-sm" onClick={message} disabled={busy}>{busy ? 'Opening…' : 'Message'}</button>
          {hasPhone && <a className="pill pill-sm pill-plain" href={phoneHref(person.phone)}>Call</a>}
          {email && <a className="pill pill-sm pill-plain" href={`mailto:${email}`}>Email</a>}
        </div>
        <ErrorNote>{error}</ErrorNote>
      </PageHead>
      <div className="page-body">
        <p className="muted-sm">Only tasks in your organizations are shown here. Their personal list and other organizations stay private.</p>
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
