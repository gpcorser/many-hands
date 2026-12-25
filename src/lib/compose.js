// Who the New message composer offers. Pure JavaScript, so it is unit-tested.

/**
 * Members this account may message: everyone in personById (built only from the member directories of
 * organizations this account belongs to) except the account itself, sorted by name. Nobody else is ever
 * listed, so the composer cannot reach unrelated accounts; the rules check the shared organization again.
 */
export function messageRecipients(personById, uid) {
  return [...(personById?.values?.() || [])]
    .filter((p) => p && p.uid !== uid && p.orgIds?.length)
    .sort((a, b) => String(a.name).localeCompare(String(b.name)) || String(a.uid).localeCompare(String(b.uid)));
}
