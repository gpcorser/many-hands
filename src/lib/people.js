// Which organizations to show on a person's page. Pure, so the privacy rule is tested directly.
//
// person.orgIds holds only organizations the VIEWER belongs to that also list this person: the app
// only ever loads the directories of the viewer's own organizations (firestore.rules allow nothing
// else), so organizations the viewer isn't in never reach this device. Personal workspaces can't
// have a second member, but are filtered out here as well, so they can never be shown.
import { orgCompactName, orgFullName } from './model.js';

const sharedOrgs = (person, orgById) => (person?.orgIds || [])
  .map((id) => orgById.get(id))
  .filter((org) => org && org.kind === 'org');

/**
 * The organization this page is "in": the one asked for (when both belong to it), else the current
 * organization (when both belong to it), else the first one both belong to.
 */
export function personOrgContext(person, orgById, { requestedOrgId = null, currentOrgId = null } = {}) {
  const shared = sharedOrgs(person, orgById);
  return shared.find((o) => o.id === requestedOrgId)
    || shared.find((o) => o.id === currentOrgId)
    || [...shared].sort((a, b) => a.name.localeCompare(b.name))[0]
    || null;
}

/** The other organizations both people belong to, as { id, label, name }, sorted by label. */
export function otherSharedOrgs(person, orgById, contextOrgId) {
  return sharedOrgs(person, orgById)
    .filter((o) => o.id !== contextOrgId)
    .map((o) => ({ id: o.id, label: orgCompactName(o), name: orgFullName(o) }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

/**
 * People grouped by organization, for the People screen. Only shared organizations (kind 'org') the viewer
 * belongs to appear; Personal workspaces never do. A person in several of them is listed under each, on
 * purpose. matches(members) filters each group (search); groups left empty by a search are dropped.
 * excludeUid leaves that account out of every group (the People screen hides the signed-in person); its
 * counts use what's left, and an organization with nobody else in it is left out. keep(org) lists an
 * organization even when it has nobody else in it or no search match (the Members screen keeps those where
 * the signed-in person may invite, so + Member stays at hand). Display only: the membership itself is untouched.
 * @param {Array} orgs        the viewer's organizations
 * @param {Function} directoryOf orgId -> membership cards ({ uid, name, role, ... }) the viewer may read
 * @returns {Array<{ org, members: Array, total: number }>}
 */
export function peopleByOrg(orgs, directoryOf, matches = (list) => list, { searching = false, excludeUid = null, keep = null } = {}) {
  return orgs
    .filter((org) => org.kind === 'org')
    .map((org) => {
      const all = (directoryOf(org.id) || [])
        .filter((m) => m.orgId === undefined || m.orgId === org.id)
        .filter((m) => !excludeUid || m.uid !== excludeUid);
      return { org, members: matches(all), total: all.length };
    })
    .filter((g) => (g.total > 0 || !excludeUid) || Boolean(keep?.(g.org)))
    .filter((g) => !searching || g.members.length > 0 || Boolean(keep?.(g.org)))
    .sort((a, b) => orgCompactName(a.org).localeCompare(orgCompactName(b.org)) || a.org.name.localeCompare(b.org.name));
}
