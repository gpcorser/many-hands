import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { auth, db } from '../firebase.js';
import { blobToBase64, preparePhoto } from '../lib/photo.js';
import { removePhoto, savePhoto } from '../services/photos.js';
import PersonAvatar from '../components/PersonAvatar.jsx';
import { useAuth } from '../lib/auth.jsx';
import { useData } from '../lib/data.jsx';
import { friendlyError, useAction } from '../lib/errors.js';
import { updateProfile } from '../services/profile.js';
import { formatPhone } from '../lib/phone.js';
import { ConfirmRow, ErrorNote, FormHead, Modal, PhoneInput, useUnsaved } from '../components/ui.jsx';
import { hasUnsavedChanges } from '../lib/forms.js';
import { confirmLeave } from '../lib/unsaved.js';
import { canGoBack } from '../components/Layout.jsx';

/**
 * Profile photo: Choose photo → preview → Save photo, or Remove photo. The image is resized and compressed on
 * the device (128px JPEG, at most 15 KB) and kept in Firestore under the same rules as the directory card;
 * initials stay the fallback everywhere.
 */
function PhotoPicker({ uid, name, hasPhoto, orgIds }) {
  const [file, setFile] = useState(null); // the prepared JPEG, not yet saved
  const [preview, setPreview] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [notice, setNotice] = useState('');
  const input = useRef(null);
  const { busy, error, setError, run } = useAction();
  useUnsaved(Boolean(file) && !busy);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  const choose = async (e) => {
    const picked = e.target.files?.[0];
    e.target.value = '';
    setNotice('');
    setError('');
    if (!picked) return;
    try {
      const blob = await preparePhoto(picked);
      setFile(blob);
      setPreview(URL.createObjectURL(blob));
    } catch (err) {
      setError(err.friendly || 'That image couldn’t be used.');
    }
  };
  const cancel = () => { setFile(null); setPreview(''); };

  return (
    <section className="photo-picker" aria-label="Profile photo">
      {preview
        ? <span className="avatar has-photo photo-preview" style={{ width: 72, height: 72 }}><img src={preview} alt="Preview of your new photo" width={72} height={72} /></span>
        : <PersonAvatar uid={uid} name={name} size={72} />}
      <div className="photo-actions">
        <input ref={input} id="photo-file" className="sr-only" type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/heic,image/heif" onChange={choose} tabIndex={-1} />
        {file ? (
          <>
            <button type="button" className="pill pill-sm" disabled={busy}
              onClick={() => run(async () => { await savePhoto(db, uid, await blobToBase64(file), orgIds); cancel(); setNotice('Photo saved.'); })}>
              {busy ? 'Saving…' : 'Save photo'}
            </button>
            <button type="button" className="textlink" disabled={busy} onClick={cancel}>Cancel</button>
          </>
        ) : (
          <>
            <button type="button" className="pill pill-sm pill-plain" onClick={() => input.current?.click()}>{hasPhoto ? 'Choose another photo' : 'Choose photo'}</button>
            {hasPhoto && !confirming && <button type="button" className="textlink danger" onClick={() => setConfirming(true)}>Remove photo</button>}
          </>
        )}
      </div>
      {confirming && (
        <ConfirmRow question="Remove your photo? Your initials are shown instead." confirmLabel="Remove" cancelLabel="Keep it" busy={busy}
          onConfirm={() => run(async () => { await removePhoto(db, uid, orgIds); setConfirming(false); setNotice('Photo removed.'); })}
          onCancel={() => setConfirming(false)} />
      )}
      <ErrorNote>{error}</ErrorNote>
      {notice && <div role="status" className="saved-note">{notice}</div>}
      <p className="muted-sm">Only members of your organizations see it. Resized on this device before upload.</p>
    </section>
  );
}

export default function EditProfile() {
  const { user, member, changeEmail } = useAuth();
  const { orgs } = useData();
  const navigate = useNavigate();
  const [name, setName] = useState(member.name);
  const [email, setEmail] = useState(member.email);
  const [phone, setPhone] = useState(formatPhone(member.phone));
  const [password, setPassword] = useState('');
  const [needsPassword, setNeedsPassword] = useState(false);
  const [notice, setNotice] = useState('');
  const { busy, error, setError, run } = useAction();

  const dirty = hasUnsavedChanges(
    { name: member.name, email: member.email, phone: formatPhone(member.phone) },
    { name, email, phone },
  );
  useUnsaved(dirty && !busy);
  // Back to where Edit profile was opened from (Me), asking first if something is unsaved.
  const close = (ask = true) => {
    if (ask && !confirmLeave()) return;
    if (canGoBack()) navigate(-1);
    else navigate('/me');
  };

  const submit = (e) => {
    e.preventDefault();
    setNotice('');
    const newEmail = email.trim();
    run(async () => {
      let emailResult = 'unchanged';
      if (newEmail.toLowerCase() !== auth.currentUser.email.toLowerCase()) {
        try {
          emailResult = await changeEmail(newEmail, needsPassword ? password : undefined);
        } catch (err) {
          // Firebase wants a recent login before an email change. Ask for the password, right here.
          if (err.code === 'auth/requires-recent-login') {
            setNeedsPassword(true);
            setError('For your security, enter your password to change your email.');
            return;
          }
          if (err.code === 'auth/wrong-password' || err.code === 'auth/invalid-credential') {
            setError("That password isn't right. Try again.");
            return;
          }
          setError(friendlyError(err));
          return;
        }
      }
      // The profile and every organization's directory card change together.
      await updateProfile(db, user.uid, { name: name.trim(), phone: phone.trim(), email: auth.currentUser.email }, orgs.map((o) => o.id));
      if (emailResult === 'verification-sent') {
        setNeedsPassword(false);
        setPassword('');
        setEmail(auth.currentUser.email);
        setNotice(`Saved. We sent a link to ${newEmail}. Your email changes after you click it and log in again.`);
        return;
      }
      close(false);
    });
  };

  return (
    <Modal title="Edit profile" onClose={() => close()} page>
      <div className="form-head">
        <PhotoPicker uid={user.uid} name={member.name} hasPhoto={Boolean(member.photo)} orgIds={orgs.filter((o) => o.kind !== 'personal').map((o) => o.id)} />
      </div>
      <FormHead title="Your details." subtitle="Only you can change these. Members of your organizations see them." />
      <form className="form" aria-label="Edit profile" onSubmit={submit}>
        <label className="lbl">Name
          <input className="field" type="text" autoComplete="name" required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="lbl">Email
          <input className="field" type="email" autoComplete="email" required maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} />
          <span className="hint">You also use this to log in. It has to be one nobody else uses.</span>
        </label>
        <PhoneInput value={phone} onChange={setPhone} />
        {needsPassword && (
          <label className="lbl">Password
            <input className="field" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
          </label>
        )}
        <ErrorNote>{error}</ErrorNote>
        {notice && <div role="status" className="saved-note">{notice}</div>}
        <button type="submit" className="pill pill-lg" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
      </form>
    </Modal>
  );
}
