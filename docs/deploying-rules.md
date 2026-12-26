# Deploying Firestore rules

`firestore.rules` in this repository is the source of truth for the live app's security rules.
The only production project is **`many-hands-7ebea`**. Always name it explicitly.

Rules are **not deployed automatically**. Merging to `main` publishes the app (GitHub Pages) but never the rules. Deploy them yourself with the Firebase CLI, as below, after the change is merged.

## CLI procedure (Windows PowerShell)

Use `npx.cmd`, because PowerShell may block the `npx.ps1` launcher. Run from the repository folder:

```powershell
# 1. Deploy exactly what is on main, with no local edits.
git checkout main
git pull
git status --short                      # must print nothing

# 2. The rules must pass their tests (needs Java 21; see docs/local-preview.md).
npm.cmd run test:rules

# 3. Sign in with a Google account that can deploy to many-hands-7ebea (Owner or Editor).
#    This opens a browser. No key file is involved.
npx.cmd firebase login

# 4. Validate on Firebase's servers without releasing anything.
npx.cmd firebase deploy --only firestore:rules --project many-hands-7ebea --dry-run

# 5. Release.
npx.cmd firebase deploy --only firestore:rules --project many-hands-7ebea

# 6. On a shared or university computer, sign out again.
npx.cmd firebase logout
```

Step 5 should end with `released rules firestore.rules to cloud.firestore` and `Deploy complete!`.

**Undo:** Firebase console → Firestore Database → Rules keeps a history of releases, and you can restore the previous one there. Then fix `firestore.rules` through a pull request and redeploy, so the repository and the live rules match again.

**Order with app changes:** if a pull request changes both the rules and the app, consider whether the old app works with the new rules and the other way round. Write the answer down in the pull request (see the next section for an example).

## Release: organization-wide visibility (projects board, short labels, Messages badge)

This change touches both the rules and the app, and **merging publishes only the app**. Deploy the rules **first**, from the reviewed pull-request commit, and merge only once that deploy succeeds.

### What each half does without the other

| State | What happens | Safe? |
| --- | --- | --- |
| **New rules, old app** (rules deployed, PR not merged yet, or an installed copy not yet reopened) | The old app keeps working exactly as before. Its queries ask for a subset of what the new rules allow. Its writes (orgs without a short label, name-only renames, tasks, comments) have the same shape and are accepted. People just don't see other projects in their organizations until they get the new app. | Yes. Nothing is exposed beyond the new, intended visibility. |
| **New app, old rules** (PR merged but rules not deployed, or rules rolled back) | The new app reads tasks per organization. The old rules refuse that query (and, for ordinary members, the per-organization project and roster queries). The app detects that every organization's task query was refused and shows **"Many Hands is being updated."** Messages still work. Creating an organization **with** a short label would be refused; without one it works. | Yes. Nothing is exposed and nothing is written wrongly, but the app is unusable until the rules are deployed. |
| **Cached PWAs** | Installed copies update themselves the next time they are opened (`registerSW({ immediate: true })`). Until then they behave as "old app" above, which works under either rules version. | Yes |

So: **rules first, then merge.** With that order, nobody sees the "being updated" screen.

Both in-between states are tested against a copy of the live rules (`tests/fixtures/firestore.rules.2026-12-17`) in `tests/release-visibility.test.js`.

### Steps (PowerShell)

```powershell
# 1. Check out the exact commit that was reviewed and passed CI (not main: this release deploys rules before merging).
git fetch origin
git checkout <reviewed-commit-sha>      # the PR's head commit; confirm it on the PR page
git status --short                      # must print nothing

# 2. Tests, then sign in, dry run and release (as in the CLI procedure above).
npm.cmd run test:rules
npx.cmd firebase login
npx.cmd firebase deploy --only firestore:rules --project many-hands-7ebea --dry-run
npx.cmd firebase deploy --only firestore:rules --project many-hands-7ebea

# 3. Only if step 2 printed "Deploy complete!": merge the pull request on GitHub.
#    "Deploy to GitHub Pages" publishes the app. "Deploy Firestore rules" does NOT run.
# 4. Sign out.
npx.cmd firebase logout
```

If the rules deploy fails, **don't merge**. Nothing has changed for anyone.

**No data changes are needed.** Existing organizations have no `shortLabel`, and the app shows their full name until an owner or admin adds one. Project memberships are unchanged; they now decide only who can *work on* a project. Everyone already in an organization will see all of its projects as soon as the rules are live. Personal lists stay private.

**Rollback.** Undo the app first, then the rules: revert the merge on `main` (Pages republishes the old app, which works under either rules version). Then, if you also want the old visibility back, restore the previous release in Firebase console → Firestore → Rules. Rolling back the rules while the new app is live shows "being updated" until the app is reverted too.

## Release: read / unread messages and explicit task status

The rules gain one block, `chatReads/{uid}/conversations/{id}` (private read states). Nothing else in the rules changes. Task status needs no rules change.

| State | What happens | Safe? |
| --- | --- | --- |
| **New rules, old app** | The old app never touches `chatReads`. Its task, message and comment writes are unchanged and accepted. | Yes |
| **New app, old rules** (merged before the rules deploy) | Status selector, Undo, updates and help all work. Reading read states is refused, so every conversation whose latest message is incoming shows as unread, and Mark read / Mark unread show "You don't have permission to do that." Messaging works. | Yes, nothing exposed or lost; read/unread just doesn't stick until the rules are live |
| **Cached PWAs** | Behave as "old app" until reopened. | Yes |

Both directions are tested against a copy of the live rules (`tests/fixtures/firestore.rules.2026-12-18`, blob c0b52fd) in `tests/release-unread.test.js`.

This release also carries the compact Projects header, entity colors, the trimmed Today screen and the assistant button move (2026-12-19, later). Those are app-only: `firestore.rules` is unchanged by them, so the rules to publish are still exactly the `chatReads` change. Deploy `firestore.rules` from the **tested branch commit named in the pull request**, not from `main` (where it doesn't exist yet).

**Order: rules first, then merge.** Use the same steps as the previous release (check out the reviewed PR commit, `npm.cmd run test:rules`, dry run, deploy, merge only after "Deploy complete!", log out). If the CLI can't reach Firebase from the network you're on, publish the exact file from that commit in Firebase console → Firestore → Rules, then confirm the newest version contains the `chatReads` block.

**No data changes.** Existing conversations have no read state; they count as unread only if the latest message is incoming, and opening one settles it.

**Rollback.** Revert the merge (old app works with either rules). Restoring the previous rules is optional: the extra block only allows each person to manage their own read state.

## Release: task trees, People by organization, Personal by default

The rules only become stricter:
- no invitations into a Personal workspace (creating or accepting one);
- no project member other than its owner;
- `personal-…` project ids are reserved for each owner's default "Personal tasks" project.

| State | What happens | Safe? |
| --- | --- | --- |
| **New rules, old app** | The old app never invites into Personal, never adds others to a Personal project, and creates projects with random ids. Everything it does is accepted as before. | Yes |
| **New app, old rules** (merged before the rules deploy) | Everything works; the old rules just don't yet refuse the forged cases above. | Yes, but Personal privacy relies on the app until the rules are live, so deploy them first |
| **Cached PWAs** | Behave as "old app" until reopened. | Yes |

**Order: rules first, then merge.**
1. Check out this pull request's commit and run `npm.cmd run test:rules`.
2. Deploy with a dry run first, as above.
3. Merge only after "Deploy complete!".

**No data changes.** "Personal tasks" is created by the app the first time someone adds a task there.

**Rollback.** Revert the merge first. The old app works with either rules version.

## Release: moving a project between organizations

This builds on the task-tree release, so release that one first (its rules, then its merge). Then:

1. Check out this pull request's commit and run `npm.cmd run test:rules`.
2. Deploy `firestore.rules` from that commit (dry run first, as above).
3. Merge only after "Deploy complete!".

| State | What happens | Safe? |
| --- | --- | --- |
| **New rules, old app** | The old app never writes `moveFrom`/`moveBy` or changes `orgId`. Its project edits keep both fields unchanged (they're absent), so they're accepted as before. | Yes |
| **New app, old rules** (merged before the rules deploy) | Everything except moving works. The first step of a move changes the project's `orgId`, which the old rules refuse ("You don't have permission to do that."). That step is a single transaction, so nothing is written. | Yes, nothing exposed or half-moved |
| **Rules rolled back mid-move** | Records not yet moved stay readable by the source organization; the moved project is readable in the destination. Its marker fields aren't in the old `validProject`, so it can't be edited until the new rules are restored and **Finish moving** is run. The old rules don't make unmoved records read-only, so source members could edit them again meanwhile. | Yes, nothing exposed or lost, but finish moves before rolling back |
| **Old app during a move** | An old cached copy editing a record not yet moved is refused, like every other client. | Yes |
| **Cached PWAs** | Behave as "old app" until reopened. | Yes |

**No backend, no cost.** The move runs in the app as the signed-in owner/admin, under the rules. There are no Cloud Functions, service accounts or administrator credentials. Firestore usage is about one read and one write per moved record, plus a final re-read of what is left.

**Schema.** No migration. Projects may carry two optional fields while a move is under way: `moveFrom` (source organization id) and `moveBy` (uid). They are removed when the move finishes.

**Rollback.** Revert the merge first. Restoring the previous rules is optional, but finish any move that's under way before you do (see the table).

## Release: project short labels and profile photos

This builds on the interface release (Include done, Tight display), which has **no rules change**: release that one by merging alone. This release needs **only `firestore.rules`**: no Storage, no billing and no data changes.

The rules allow these new things, and nothing else changes:
- projects may carry an optional `shortLabel` (same format and same editors as other project settings);
- `members/{uid}` and a person's own `orgMembers` cards may carry an optional `photo` version number, set only by that person;
- two new collections: `profilePhotos/{uid}` (private) and `orgPhotos/{orgId}_{uid}` (members of that organization, while the owner is a member too). Each holds a JPEG thumbnail of at most 20,000 characters.

| State | What happens | Safe? |
| --- | --- | --- |
| **New rules, old app** | The old app never writes these fields or collections. Everything it does is accepted as before. | Yes |
| **New app, old rules** (merged before the rules deploy) | Setting a short label or saving a photo is refused ("You don't have permission to do that.") and nothing is written, because each is a single batch. Everyone shows initials. Removing a member is also refused, because that batch now deletes the photo copy too. | Yes, but removals wait for the rules: deploy them first |
| **Cached PWAs** | Behave as "old app" until reopened. | Yes |

**Order:**
1. Check out this pull request's commit and run `npm.cmd run test:rules`.
2. Deploy `firestore.rules` (dry run first, as above).
3. Merge only after "Deploy complete!".

**No data changes.** There is no backfill: existing projects have no label and everyone starts with initials.

**Rollback.** Revert the merge first. Restoring the previous rules is optional, but do it only after the revert: under the old rules, a project with a short label, and a profile or directory card with a `photo` number, can't be edited until that field is removed. Photo documents left behind are unreadable under the old rules.

## Release: task categories and outside delegation (PR #13)

**Deploy the Firestore rules first, then merge the app.** This release needs **only `firestore.rules`**: no Storage, no billing and no data changes.

The rules allow one new thing, and nothing else changes: a task may carry an optional `delegatedTo`, the name of someone outside Many Hands who is doing it.
- It must be absent, null, or text of 1 to 80 characters that isn't only spaces.
- It may be non-null only while the status is `waiting` or `done`.
- The people who can already change a task's status can set or clear it: project managers, the assignee, and the creator of an unassigned task. It is added to `contentFields()` and to the assignee's allowed-change list.
- Reading, assignment, identity, moves and the allowed statuses are unchanged. The legacy `doing` status stays valid in the rules, so old records remain editable. The app no longer offers it.

| State | What happens | Safe? |
| --- | --- | --- |
| **New rules, old app** (rules deployed, PR not merged yet) | The old app never writes `delegatedTo`; everything it does is accepted as before. Once someone using the new app has delegated a task, an old copy shows it as Waiting. From an old copy, choosing To Do or giving that task back is refused ("You don't have permission to do that.") and nothing is written, because the name may not stay on a To Do task. | Yes |
| **New app, old rules** (merged before the rules deploy) | Saving **Delegated** ("Who is doing it?") is refused and nothing is written, because the old rules don't allow the field. Everything else works. | Yes, but Delegated doesn't work: deploy the rules first |
| **Cached PWAs** | Behave as "old app" until reopened. | Yes |

**Order:**
1. Check out this pull request's reviewed commit and run `npm.cmd run test:rules` (includes `tests/delegation.rules.test.js`).
2. Deploy `firestore.rules` to `many-hands-7ebea` (dry run first, as above).
3. Merge only after "Deploy complete!". Merging publishes the app; it never deploys the rules.

**Assistant worker.** `worker/src/tools.js` (the assistant's tool list) no longer offers In progress. The worker is deployed separately by its owner. Until it is redeployed, the model may still ask for `doing`; the app refuses that and tells the person which statuses it can set. Either order is safe.

**No data changes.** No task is migrated. Legacy In progress tasks are shown as To Do.

**Rollback.** Revert the merge first. Restoring the previous rules is optional, but do it only after the revert: under the old rules, a task that has a `delegatedTo` value can't be edited at all until that field is removed.

## Release: All Tasks, Members, invitations in Messages, compose, calendar ownership

**Deploy the Firestore rules first, then merge the app.** This release needs **only `firestore.rules`**: no indexes, no Storage, no data changes.

The rules allow one new thing: the **invitee** may decline their own invitation.
- `invites/{id}` update, new branch: the invite is `pending`, its `email` equals the signed-in account's **verified** email, only `status` changes, and it becomes `declined`. A declined invite can never be accepted (accepting needs `pending`).
- Nothing else changes. Reading invitations is unchanged: org owners/admins read their organization's; the invitee reads only invites whose `email` equals their verified email. That existing rule is what lets Messages find a person's invitations with `where('email', '==', <verified email>)`, a single-field equality query that needs **no composite index**.
- Accepting several invitations to the same organization and project in one batch needs no rule change: each one passes the existing accept branch because the batch creates (or already has) the memberships it grants.
- Messaging rules are unchanged. The composer uses the existing conversation id (two sorted uids) and the existing create/send rules, which already require the two people to share the conversation's organization.

| State | What happens | Safe? |
| --- | --- | --- |
| **New rules, old app** | The old app never declines; everything else is as before. | Yes |
| **New app, old rules** | **Decline** is refused ("You don't have permission to do that.") and nothing is written; the invitation stays in Messages. Accept, compose, the calendar filter and everything else work. | Yes, but Decline doesn't work: deploy the rules first |
| **Cached PWAs** | Behave as "old app" until reopened. | Yes |

**Order:**
1. Check out this pull request's reviewed commit and run `npm.cmd run test:rules` (includes `tests/invitations-messages.rules.test.js`).
2. Deploy `firestore.rules` to `many-hands-7ebea` (dry run first, as above).
3. Merge only after "Deploy complete!". Merging publishes the app; it never deploys the rules.

**No data changes, no indexes.** Existing pending invitations simply start appearing in the invitee's Messages once their email is confirmed.

**Rollback.** Revert the merge. Restoring the previous rules is optional; invitations already declined stay declined either way (the old rules can't accept them, because accepting needs `pending`).

## Release: three roles, edit forms, comments, confirmed deletes (ADR-018)

**Deploy the Firestore rules first, then merge the app.** Only `firestore.rules` changes: no indexes, no Storage, no data changes required.

What the rules change:
- Roles are `owner`, `admin`, `viewer`; legacy `member` is treated as `viewer`. Owners may set `admin`/`viewer`/`member`; administrators may remove `viewer`/`member` members; invitations may carry `viewer`/`member` (owners and admins) or `admin` (owners only).
- Projects: owners and administrators create (no roster row required) and edit. Tasks: owners and administrators create, edit and delete anywhere in their organization; the responsible member may be any member. `projectMembers` roles no longer grant editing.
- Roles: besides the owner's role changes, an owner or administrator may promote a `viewer`/`member` of their organization to `admin` (never their own record, role only). Demoting administrators stays owner-only.
- Comments: any member of the organization (including viewers) may comment and edit their own; the author or an owner/admin may delete. Activity entries: owners and administrators.
- Unchanged: organization boundaries, invitations discovery, messaging, photos, personal workspaces, and `delete: if false` on projects and organizations.

| State | What happens | Safe? |
| --- | --- | --- |
| **New rules, old app** | Owners and administrators work as before. Members (now viewers) who were project managers or contributors get "You don't have permission…" when editing; nothing is written. Old apps show the `viewer` role without a label. | Yes |
| **New app, old rules** | Inviting as Viewer, changing a role to Viewer, an administrator's "Make administrator", creating a project, and administrators creating tasks outside their projects are refused. | No: deploy the rules first |
| **Cached PWAs** | Behave as "old app" until reopened. | Yes |

**Order:**
1. Check out the reviewed commit (the PR's final head) and run `npm.cmd run test:rules` (includes `tests/roles.rules.test.js`).
2. Deploy `firestore.rules` to `many-hands-7ebea` (dry run first, as above).
3. Merge only after "Deploy complete!". Merging publishes the app.
4. Before or after: an owner should make anyone who still needs to edit an **Administrator** (Members → role). Nobody is promoted automatically.
5. Optional, later, and only with explicit approval: `node scripts/migrate-member-to-viewer.mjs --project many-hands-7ebea` (dry run; lists the changes), then `--apply --confirm many-hands-7ebea`. It renames stored `member` to `viewer` on memberships and pending invitations, never touches owners or administrators, saves a rollback file, and changes no one's powers. Not required: the rules and the app already treat `member` as Viewer.

**Rollback.** Revert the merge, then restore the previous rules if needed. Under the old rules, `viewer` memberships (written by the new app) are refused on write but still readable; run the migration's `--rollback` file, or set those roles back to `member`, if you roll the rules back.

## Automated deployment (not configured)

`.github/workflows/deploy-firestore-rules.yml` can deploy the rules from GitHub, but it is **manual only** and needs credentials that don't exist yet:

- It runs only from **Actions → Deploy Firestore rules → Run workflow**, and you must type `many-hands-7ebea` to confirm.
- Its first step stops the run before anything else if the target isn't `many-hands-7ebea`, if the confirmation doesn't match, or if the `FIREBASE_SERVICE_ACCOUNT` secret is missing.
- The target is written in the workflow itself. It is never read from `src/firebase.config.js`, which holds a commented-out config for another project.
- `tests/deploy-workflow.test.js` (part of `npm test` and CI) fails if the workflow gains an automatic trigger, reads the project from app source, or names another project.

To turn it on later: create a service account in project `many-hands-7ebea` with the **Firebase Rules Admin** and **Service Usage Consumer** roles. Add its JSON key as the repository secret `FIREBASE_SERVICE_ACCOUNT`, then delete the key file. Making it run automatically on merge again is a separate, deliberate change to the workflow and its test.
