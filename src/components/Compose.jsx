// New message: pick a member, write, send. The recipients are exactly the people this account already shares
// an organization with (the directories it may read), never anyone else, and the rules re-check that the
// two still share one. Sending to someone you already talk with continues that conversation: its id is
// fixed by the two account ids (chat-contract.js conversationIdFor), so no duplicate thread is made.
import { useId, useState } from 'react';
import { useData } from '../lib/data.jsx';
import { useAction } from '../lib/errors.js';
import { MAX_CHAT_MESSAGE_LENGTH, conversationIdFor } from '../lib/chat-contract.js';
import { openConversation, sendChatMessage } from '../lib/chat.js';
import { orgCompactName } from '../lib/model.js';
import { messageRecipients } from '../lib/compose.js';
import { ErrorNote, Modal } from './ui.jsx';

export default function ComposeMessage({ onClose, onSent }) {
  const { uid, personById, orgById, conversations, directoriesLoading } = useData();
  const ids = useId();
  const recipients = messageRecipients(personById, uid);
  const [to, setTo] = useState('');
  const [text, setText] = useState('');
  const { busy, error, setError, run } = useAction();
  const person = recipients.find((p) => p.uid === to) || null;

  const submit = (e) => {
    e.preventDefault();
    if (!person) { setError('Choose who to send it to.'); return; }
    run(async () => {
      // Keep an existing conversation's organization if it's still shared; otherwise any shared one.
      const existing = (conversations || []).find((c) => c.id === conversationIdFor(uid, person.uid));
      const orgId = person.orgIds.includes(existing?.orgId) ? existing.orgId : person.orgIds[0];
      const conversationId = await openConversation(uid, person.uid, orgId);
      await sendChatMessage(conversationId, uid, text, orgId);
      onSent?.({ conversationId, name: person.name });
      onClose();
    });
  };

  return (
    <Modal title="New message" onClose={onClose}>
      {directoriesLoading && !recipients.length ? (
        <p className="muted modal-note" role="status">Loading members…</p>
      ) : !recipients.length ? (
        <p className="muted modal-note" role="status">
          There's nobody to message yet. You can message members of the organizations you belong to; join or start one first.
        </p>
      ) : (
        <form className="form form-compact" aria-label="New message" onSubmit={submit}>
          <label className="lbl" htmlFor={`${ids}-to`}>To
            <select id={`${ids}-to`} className="field select" required value={to} onChange={(e) => setTo(e.target.value)}>
              <option value="" disabled>Choose a member…</option>
              {recipients.map((p) => (
                <option key={p.uid} value={p.uid}>
                  {p.name} ({p.orgIds.map((id) => orgCompactName(orgById.get(id))).filter(Boolean).join(', ')})
                </option>
              ))}
            </select>
          </label>
          <label className="lbl" htmlFor={`${ids}-text`}>Message
            <textarea id={`${ids}-text`} className="field" rows={4} required maxLength={MAX_CHAT_MESSAGE_LENGTH}
              value={text} onChange={(e) => setText(e.target.value)} placeholder={person ? `Message ${person.name}` : 'Write a message'} />
          </label>
          <ErrorNote>{error}</ErrorNote>
          <button type="submit" className="pill pill-lg" disabled={busy || !to || !text.trim()}>{busy ? 'Sending…' : 'Send'}</button>
        </form>
      )}
    </Modal>
  );
}
