import { useCallback, useState } from 'react';

const MESSAGES = {
  'auth/email-already-in-use': 'That email already has an account. Each email can only be used once.',
  'auth/invalid-email': "That doesn't look like an email address.",
  'auth/weak-password': 'That password is too weak. Use at least 8 characters.',
  'auth/wrong-password': "That email and password don't match. Check them and try again.",
  'auth/invalid-credential': "That email and password don't match. Check them and try again.",
  'auth/user-not-found': "That email and password don't match. Check them and try again.",
  'auth/too-many-requests': 'Too many tries. Wait a few minutes, then try again.',
  'auth/network-request-failed': "Can't reach the server. Check your connection and try again.",
  'auth/user-token-expired': 'You need to log in again.',
  'permission-denied': "You don't have permission to do that.",
  'resource-exhausted': 'Many Hands has hit its usage limit for now (too many reads or writes). Nothing was changed. Wait a while, then try again.',
  unauthenticated: 'You need to log in again.',
  'deadline-exceeded': 'The server took too long to answer. Check whether the change was saved before trying again.',
  aborted: 'Someone else changed this at the same moment. Try again.',
  unavailable: "Can't reach the server. Check your connection and try again.",
  'app/offline': "You're offline. This works again once you're back online.",
  'app/already-taken': 'Someone else just took this task.',
  'app/invalid-conversation': 'This conversation could not be opened.',
  'app/invalid-chat-message': 'Enter a message up to 2000 characters.',
  'app/chat-not-allowed': "You can't send messages in this conversation.",
  'app/move-stale': 'This project has already moved or changed. Reload the page and try again.',
  'app/move-in-progress': 'A move of this project is already under way. Finish that move first.',
  'app/move-needs-choice': 'Some members of this project aren’t in the destination. Choose what happens to them, then continue.',
  'app/move-incomplete': 'Some records could not be moved yet. Nothing is lost: choose “Finish moving” to try again.',
};

export function friendlyError(error) {
  return MESSAGES[error?.code] || error?.friendly || 'Something went wrong. Please try again.';
}

// What kind of failure this was, so people, logs and agents can tell a refusal by the access rules
// from bad input, a usage limit (quota) or a network problem without parsing messages.
const KINDS = {
  permission: ['permission-denied'],
  invalid: ['app/invalid-task', 'app/invalid-status', 'app/invalid-conversation', 'app/invalid-chat-message', 'invalid-argument'],
  quota: ['resource-exhausted', 'auth/too-many-requests'],
  auth: ['unauthenticated', 'auth/user-token-expired'],
  network: ['unavailable', 'deadline-exceeded', 'app/offline', 'auth/network-request-failed'],
  conflict: ['aborted', 'app/already-taken', 'app/undo-stale', 'app/move-stale', 'app/move-in-progress'],
};
export function errorKind(error) {
  const code = error?.code;
  return Object.keys(KINDS).find((kind) => KINDS[kind].includes(code)) || 'other';
}

/**
 * Everything worth logging about a failure: { kind, code, message, detail, problems? }. `message` is what the
 * person sees; `code` is Firebase's or the app's own (e.g. permission-denied, resource-exhausted,
 * app/invalid-task); `detail` is the raw error text (the rules emulator explains refusals there).
 */
export function describeError(error) {
  const out = { kind: errorKind(error), code: error?.code || null, message: friendlyError(error), detail: String(error?.message || error || '') };
  if (error?.problems) out.problems = error.problems;
  return out;
}

// Runs an async action and tracks its busy and error state for the button that started it.
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = useCallback(async (action) => {
    setBusy(true);
    setError('');
    try {
      return await action();
    } catch (e) {
      const info = describeError(e);
      console.error(`Many Hands action failed: ${info.kind} (${info.code})`, e);
      setError(info.message);
      return undefined;
    } finally {
      setBusy(false);
    }
  }, []);
  return { busy, error, setError, run };
}
