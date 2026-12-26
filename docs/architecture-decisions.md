# Architecture decisions

Each record states the decision, why it was made, what it costs, and how it is verified. Examples use synthetic names only.

## ADR-001: Organizations → Projects → Tasks, and issues become projects

**Context.** Version 1 had one shared community. *Issues* grouped *tasks*, and every signed-in account could read everything.

**Decision.** The new model has three levels: an organization contains projects, and a project contains tasks. Each legacy issue becomes a project **with the same document id**. Each legacy task keeps its id, its `issueId` (kept only for history), and gains `projectId = issueId` and `orgId`. The app never shows the word "issue" again.

**Why.** An issue already worked like a small project: it had a title, an owner and a set of tasks. Turning "issue" into "project" removes a level instead of adding one, and reusing ids means no relationship needs remapping.

**Cost.** Small legacy issues become small projects. Managers can archive the ones they don't need. The `issues` collection stays in the database, closed to all access, so a rollback is possible.

## ADR-002: Permissions are explicit membership documents checked by Firestore rules

**Decision.** Access is granted only by documents with predictable ids:

| Document | Meaning |
| --- | --- |
| `orgMembers/{orgId}_{uid}` | role `owner`, `admin` or `member`, plus the person's directory card (name, email, phone) |
| `projectMembers/{projectId}_{uid}` | role `manager` or `contributor` |

The rules check these with `exists()` and `get()`. **Reading** anything in an organization needs only the organization membership (ADR-009). **Working on** a project needs **both** memberships, so removing someone from an organization revokes everything in it at once, even if a stale project membership remains.

### Precise permissions

"On P" means the person has a project membership for P *and* an organization membership for P's organization.

| Action | Owner | Admin | Org member (not on project) | Contributor | Project manager |
| --- | --- | --- | --- | --- | --- |
| Read the org name and its member directory | ✓ | ✓ | ✓ | ✓ | ✓ |
| Read every project, project roster, task, comment and activity entry in the org | ✓ | ✓ | ✓ | ✓ | ✓ |
| Rename the org, set or remove its short label | ✓ | ✓ | | | |
| Change org roles (member ↔ admin) | ✓ (not their own) | | | | |
| Remove members | ✓ (anyone except the owner) | ✓ (ordinary members only) | leave only | leave only | leave only |
| Create invitations | ✓ (any role) | ✓ (member role only) | | | |
| Create a project (becomes its manager) | ✓ | ✓ | ✓ | ✓ | ✓ |
| Edit project, archive it, add or remove members (including themselves), change project roles | ✓ | ✓ | | | ✓ |
| Create a task (unassigned, or assigned to themselves) | if on it | if on it | | ✓ | ✓ |
| Create a task assigned to someone else | | | | | ✓ |
| Claim an unassigned task | if on it | if on it | | ✓ | ✓ |
| Update a task they hold (details, status, give it back) | | | | ✓ | ✓ |
| Edit an unassigned task they created | | | | ✓ | ✓ |
| Assign or reassign anyone eligible; edit any task | | | | | ✓ |
| Delete a task | | | | own, if unassigned or theirs | ✓ |
| Comment | if on it | if on it | | ✓ | ✓ |
| Edit or delete a comment | own | own | | own | own; may delete any |

Rules that apply to everyone:

- **Eligible assignee:** the assignee must currently be in both the project and its organization. This is checked whenever the assignee changes.
- **No boundary moves:** `orgId`, `projectId`, `createdBy` and `createdAt` can never change on a task. Comments and activity carry the task's `orgId`/`projectId`, and those are checked against the task.
- **No self-escalation:** nobody can change their own role, create their own membership except as a project's creator or an organization's founder, or join through an invitation with a role other than the one it names.
- **Activity is append-only** and is always written as the signed-in person (`actorId == uid`).
- **Personal workspace:** organization id `personal-{uid}` and kind `personal`. Only that uid can create it. Invitations to it are refused, and nobody else can become a member, so organization-wide reading never reaches it.
- **No super-user read:** console-appointed app admins (`admins/{uid}`) can only lift or create app-wide bans. They have no path to any organization's data.

**Cost.** A read costs one `exists()` lookup (the org membership). Queries must filter on `orgId` so the rules can prove access. A query without it, or naming an org the person isn't in, is refused as a whole.

**Verified by.** `tests/orgs.rules.test.js` (36 emulator tests), `tests/starting-org.test.js` and `tests/firestore.rules.test.js`.

## ADR-003: Directory cards copied onto org memberships

**Context.** Version 1 let everyone read every profile (`members/{uid}`). Firestore rules can't evaluate "do these two people share *any* organization" without knowing which one.

**Decision.** `members/{uid}` is now readable only by its owner. Each organization membership carries a copy of the name, email and phone, and organization members read those copies. The app updates the profile and every copy in one batch, and the rules make sure the copy's email equals the login email.

**Cost.** The data is duplicated. If someone edits a card directly, only their own card changes. Private messages still identify people by uid. Starting a conversation requires knowing a uid, which the app only exposes to people who share an organization (see limitations in the journal).

## ADR-003b: Private messages only between people who share an organization

**Context.** Version 1 allowed a conversation between any two registered accounts, and its messages were checked only for participation. Profiles are now private and uids are only shown inside shared organizations. But someone who learned a uid earlier (from the old app's open member list, or from an organization they later left) could still start or continue a conversation.

**Decision.** Each conversation carries `orgId`. Creating a conversation, updating its summary, and adding a message all require **both** participants to be members of that organization right now. Sending may re-link the conversation to another organization they both still share. Conversations created before this change (no `orgId`) remain readable by their two participants, and are linked on the next message if the two still share an organization. Otherwise they become read-only. Checking whether a conversation exists is only allowed for ids that include your own uid, so nobody can probe whether two other people have talked.

**What could leak before the fix.** No contact details: profiles were already private and conversations hold no contact fields. The exposure was unsolicited messages from someone with no shared organization, plus probing whether a conversation existed between two other uids.

**Verified by.** `tests/chat.rules.test.js` (strangers, people who left, legacy conversations, probing) and the invite UI test (message, then removal makes the thread read-only).

## ADR-004: Invitations without a server

**Context.** There is no backend apart from a Cloudflare Worker that proxies the AI assistant. That Worker holds no Firebase credentials, and adding them would give it broad database power.

**Decision.** Invitations are enforced entirely by the rules:

- `invites/{randomId}` holds the email (stored lowercase), roles, `expiresAt` (1 to 14 days ahead, checked by the rules) and `status`.
- Only someone whose Firebase Auth token says `email_verified == true` for that exact email can read or accept the invitation.
- Accepting is one batch: the invite changes from `pending` to `accepted` (stamped with the person's uid), and the memberships are created. Each half of the batch checks the other with `getAfter()`. A second acceptance fails because the invite is no longer `pending`, even after the person leaves.
- Many Hands sends no email. The inviter copies a link to the app. Email verification uses Firebase Auth's built-in verification email (no paid service).

**Cost.** Invitees must verify their email first. Invitations can't reach people who sign in by phone number (not supported anyway).

## ADR-005: A service layer with the database passed in

**Decision.** All reads and writes live in `src/services/*.js` (no React). Every function takes the Firestore `db` as its first argument. The screens pass the app's instance, and the emulator tests pass a test instance, so **the tests exercise the same writes the app makes**. The pure helpers in `src/lib/model.js`, `permissions.js` and `today.js` hold the shared vocabulary and screen logic.

**Future agents.** Radar or Chief of Staff would call these services as a specific signed-in identity, subject to the same rules. No agent credentials, AI providers or privileged paths were added in this iteration.

## ADR-006: Shared-device privacy

**Decision.**
- Logging out clears Firestore's IndexedDB offline cache, sessionStorage (assistant chat) and per-person `mh-*` localStorage keys, then reloads.
- A `mh-cache-owner` marker records whose cache is on the device. If a different account signs in, or a previous clear failed because another tab held the cache, the cache is wiped before anything is read.
- Other open tabs reload when the account signs out.
- The service worker (Workbox) precaches only static files (`js, css, html, svg, png`). It caches no Firestore responses.

**Verified by.** The UI test "on a shared device, logging out wipes the offline copy…".

## ADR-008: Releases that tolerate partial deploys

**Context.** Merging deploys the app (GitHub Pages). Since December 2026 the rules are deployed **by hand** with the Firebase CLI (`docs/deploying-rules.md`); merging never publishes them. Installed PWAs may keep running an old version until they are reopened.

**Decision.**
- The migration only *adds* fields the old app never writes, so it can run while people use the old app. A `--content-only` catch-up run moves records created in the gap, and never adds people.
- If the new app finds its membership query refused (the database is still on the old rules), it shows "being updated" instead of an empty first-run screen. The organization-wide release adds a second signal: if every organization's task query is refused, the app shows the same screen.
- The old app under the new rules can read nothing (it shows "Loading…") and can't write. That's unfriendly but safe.
- The service worker now registers with `registerSW({ immediate: true })`, so future versions replace an open old version automatically. The version currently in production doesn't have this, so this one release needs "close and reopen".
- The migration CLI separates emulator and production by project id (`demo-` ids are emulator-only) and by whether `FIRESTORE_EMULATOR_HOST` is set, and it refuses backup folders that Git could pick up.

**Verified by.** `tests/release-gap.test.js` (old rules + migrated data), `tests/migration.test.js` (concurrent edits, deletion mid-run, catch-up, rollback modes, CLI round trip and guards), and a browser check of the "being updated" screen against the old rules.

## ADR-007: Phone-first navigation

**Decision.** The phone tab bar has six tabs: Today, My tasks, Projects, People, Messages, Me. Calendar is linked from Today, My tasks and Me, and it is in the desktop sidebar. The organization switcher is a native `<select>` that appears only when someone belongs to more than one organization. Today and My tasks always show every organization, so daily use never requires switching. Adding a task needs only a title when the page already knows the project. Everything else sits behind "More details".

**Why.** The audience includes people with little technical experience. Fewer choices and fewer levels matter more than feature density.

## ADR-009: Organization-wide visibility replaces project-private projects (December 2026)

**Context.** Before this change, a project and its tasks were readable only by people on that project. Org owners and admins saw project names but not tasks. Organizations asked for a shared overview: everyone in an organization should see what all of its projects are doing.

**Decision.**
- **Reading follows the organization.** Every current member of an organization can read all of its projects, project rosters, tasks, comments and activity (`canReadOrg(orgId)` in `firestore.rules`). Project membership is no longer needed to view anything.
- **Changing follows roles, unchanged.** Adding, taking, editing, assigning, deleting and commenting still need a place on the project. Project settings and rosters still need a project manager or an org owner/admin. Invitations still need an owner/admin, and role changes still need the owner. The UI shows a view-only note ("You: Can view") instead of buttons that would fail. Org owners/admins can still put themselves on a project ("Join as project manager").
- **Boundaries stay where they were.** Membership of one organization never exposes another. A personal workspace can only ever have its owner as a member, so its lists stay private. Removing someone from an organization ends their access to everything in it immediately.
- **Queries are per organization.** The app runs one listener per organization for projects, rosters and tasks (`orgProjectsQuery`, `orgProjectMembersQuery`, `orgTasksQuery`), instead of one per project. A refused organization resolves to an error state after a few retries, never an endless "Loading…".

**Consequences.** Anyone already in an organization on the live app will see its other projects as soon as these rules are deployed. No records change. "Needs someone" on Today, and the Add task project list, offer only projects the person is on.

**Verified by.** `tests/orgs.rules.test.js` (org-wide reads, view-only refusals, cross-org and personal isolation, removal), `tests/release-visibility.test.js` (both mixed-deploy states, against a copy of the live rules), `tests/starting-org.test.js`, and the UI test "an invited person joins…, sees the whole organization, and works only on their project".

## ADR-010: The Projects board, short labels, and the Messages badge

**Board.** Projects shows every organization I belong to, with one row per task: Org · Project · Task · Person · Status. The grouping, search and sorting are a pure module (`src/lib/board.js`, unit-tested).
- Organizations always stay together. Sorting by Org reorders organizations; other columns sort within each organization.
- Every row names its own project, so sorting by task never suggests a task belongs to another project.
- Projects without tasks keep one row, so they stay discoverable.
- Done tasks and archived projects appear only when "Include done tasks and archived projects" is on.
- From 640px wide it is a real `<table>`, with `aria-sort` on button headings. Below that, each organization is a list of two-line rows (task, then project · person · status), with a sort bar of buttons. The page never scrolls sideways.
- Expand/collapse triangles are separate buttons from the sort controls. Choices are kept in `localStorage` per signed-in uid. Like other per-person settings, they are cleared when that person logs out (ADR-006).

**Short label.** `orgs.shortLabel` is optional: `^[A-Za-z0-9]{1,10}$`, enforced in the rules and in the form. It is a display value, so duplicates are allowed. It appears in compact Org cells. Headings and details keep the full name. Without a label, the cell shows the full name, truncated with an ellipsis, with the full text in the DOM and a tooltip, and the group heading shows it in full. Existing records were not rewritten.

**Messages badge.** *(Replaced by read/unread in ADR-012.)* It counts conversations, not messages: the summary's `lastSenderId` is the other participant, and I can still reply (we still share an organization, the same condition the rules check for sending). It reuses the conversation summaries the Messages list already listens to. One shared listener in `DataProvider` serves both. No message histories are loaded. Reading never changes the count; a successful reply makes me the last sender, which clears it. It doesn't try to judge whether a message asks a question. Logic: `conversationsAwaitingReply()` in `src/lib/chat-contract.js`.

**Verified by.** `tests/board.test.js`; `tests/chat-contract.test.js`; badge emulator tests in `tests/chat.rules.test.js`; short-label rules tests in `tests/orgs.rules.test.js`; the UI tests "Projects board…" and "an invited person joins…" at phone and desktop sizes.

## ADR-011: Explicit task status with a safe Undo (December 2026)

**Problem.** Status changed as a side effect: posting an update defaulted a To do task to In progress, Need help always set Waiting, and lists finished tasks with an unlabeled checkmark. People couldn't tell what they had changed, or take it back.

**Decision.**
- One **Status** selector in the task panel: four labeled buttons (To do · In progress · Waiting · Done) with the current one pressed (`aria-pressed`). Buttons, not radio buttons, because arrow keys move a radio group's selection and would change the status by accident. Edit details no longer has a status field.
- Updates, comments and help requests never change the status. Need help can also set Waiting, only when its checkbox is ticked. List rows say **Mark done**.
- `setStatus` (`src/services/tasks.js`) runs in a transaction, so the history records the task's *real* old status ("Status: To do → Done"), and returns `{ taskId, from, to, at }`, where `at` is the `updatedAt` that write produced (read back from the server).
- **Undo** (`undoStatusChange`) re-reads the task in a transaction and proceeds only if the status is still `to` **and** `updatedAt` still equals `at` (`undoProblem` in `src/lib/status.js`). Any later save by anyone, even setting the same status again, changes `updatedAt`, so Undo is refused with a message instead of overwriting newer work. The undo is itself a recorded status change.
- One app-wide provider (`src/components/StatusUndo.jsx`) holds the last change, so Undo works from the panel (inside the dialog) and from list rows (a bar above the navigation). The assistant's Undo uses the same check.

**No rules change.** The writes have the same shape as before. **Verified by** `tests/status.test.js`, `tests/status.rules.test.js`, `tests/release-unread.test.js` and the first UI test.

## ADR-012: Messages read / unread replaces "awaiting your reply" (December 2026)

**Decision.** Each person's read state for a conversation is their own document, `chatReads/{uid}/conversations/{conversationId}` = `{ readUpTo, markedUnread, updatedAt }`.
- **Private and synced.** Only the owner can read or write it (rules: `ownerId == uid()`), and only for a conversation they participate in. It lives in Firestore, so every device sees it. No participant can see or change another's.
- **Unread** = `markedUnread`, or the summary's latest message is from the other person and newer than `readUpTo` (`isConversationUnread` in `src/lib/chat-contract.js`). The summary's `updatedAt` equals the latest message's `createdAt` (the rules already require it), so the badge needs only the summaries the Messages list already listens to, plus one listener on my read states. No message histories.
- **Concurrent arrivals.** `readUpTo` is set to the `createdAt` of the newest *incoming message actually loaded* (or, from the list, the summary time the list showed), never "now". A message that arrives meanwhile is newer, so it stays unread. Writes are transactions that only move `readUpTo` forward, and the rules refuse a backward move or a future time, so two devices can't undo each other.
- **Opening** a visible conversation marks it read and clears `markedUnread`. A background tab doesn't. **Mark unread** sets the flag and returns to the list; it lasts until the conversation is opened again or marked read. My own messages never make a conversation unread for me.
- **Historical conversations** (no shared organization any more) can still be opened and marked: the rules check participation, not the ability to send.
- **Existing conversations** have no read document. That means "nothing read yet": unread if the latest message is incoming. It is the set the old badge showed (plus read-only ones), so counts barely move at release, and opening a conversation once settles it. No data migration.

**Verified by** `tests/chat-contract.test.js`, the read/unread tests in `tests/chat.rules.test.js` (two users, two devices, concurrent arrivals, privacy, refused writes), `tests/release-unread.test.js`, and the two-browser UI test.

## ADR-013: One task tree for Today, My tasks and Projects; Personal as the default destination (December 2026)

**Context.** Projects already showed Organization → Project → Task. Today and My tasks were flat lists, so the same task looked different on each screen and long lists repeated "Project · ORG" on every row. The global Add task picked the last-used or first project, which could quietly put a private note into a shared organization.

**Decision.**
- `src/lib/board.js` builds the tree for all three screens (`onlyWithTasks` hides empty groups on Today and My tasks; `includeDone` and `includeArchived` are separate). `src/components/TaskTree.jsx` renders it. Expansion is one model everywhere: organizations open unless closed, projects closed unless opened, so every screen starts with organization and project rows and tasks hidden.
- Today and My tasks remember their view per screen and per account in localStorage (`mh-today-*:<uid>`, `mh-mytasks-*:<uid>`). Projects and People remember theirs only for the current visit, in memory: the navigation calls `startVisit()` to start fresh; Back from a detail page finds the visit and restores it, scroll position included.
- The Sort by menu is gone. The desktop table keeps its column headings, which sort tasks inside each project.
- Each account's Personal workspace (`personal-<uid>`, kind `personal`) has a default project at the reserved id `personal-<uid>-tasks` ("Personal tasks"). The global Add task always starts there. `ensurePersonalTasks()` creates the workspace and project through the normal create paths when missing. Two devices doing it at once can't make two, because the ids are fixed and the rules refuse a second create; the loser confirms the winner's record on the server. The rules reserve `personal-…` project ids for that one case, so nobody can claim another account's default project id first.
- Personal privacy no longer relies on invitations being impossible to create. The rules now refuse, from the id alone, invitations to a Personal workspace, accepting one, and any project member other than the owner.

**Consequences.** Rules change (small, only stricter): deploy before merging the app. No data migration. Existing Personal projects ("My list") stay; "Personal tasks" is added the first time the global Add task saves into Personal.

## ADR-014: Moving a project to another organization, in the app, under the rules (December 2026)

**Context.** Projects sometimes start in the wrong place: a Personal list that becomes a club project, or a project created in the wrong organization. Every record (project, project memberships, tasks, comments, history) carries `orgId`, and the rules decided visibility from it, so the rules refused any change to it. The feature had to be in the app, without administrator credentials in the browser, without a paid backend, and without letting anyone rewrite `orgId` freely.

**Decision.**
- **Who:** an owner or administrator of both the source and the destination (for Personal, its owner). A project manager alone can't move a project. Nobody can move into another account's Personal workspace. The default Personal project (`personal-<uid>-tasks`) never moves. The rules check all of this. The app only hides what the rules would refuse (`src/lib/transfer.js`).
- **How (client-side, resumable, `src/services/transfer.js`):**
  1. One transaction moves the project document (`orgId`) and stamps `moveFrom` and `moveBy`. In the same transaction it cancels the project's pending invitations, so an old invitation can't grant anything in the destination.
  2. Memberships, tasks, comments and history then follow in batches of up to 200 writes. A refused batch is retried in halves.
  3. Each pass re-reads what's left in the source, so anything written there meanwhile is picked up. When nothing is left, the marker is cleared.
- **Rules ("follows the project"):** a record may change `orgId`, and nothing else, only to the organization its project is in now (`getAfter`), and only by an owner or administrator of that destination.
  - A task may also lose its assignee in the same write, and only if the assignee isn't in the destination.
  - A project membership may only move for someone who is in the destination; anyone else's membership can be deleted.
  - History entries are never deleted.
  - A second move can't start until the first is finished.
  - **Read-only while moving:** a record not yet moved (its `orgId` differs from its project's) can't be created, edited or deleted by anyone, in either organization; it can only follow the project. So nobody in the source can change what the mover previewed (for example, promoting someone who will arrive in the destination as a manager), and source-side edits can't race the batches. New work happens in the destination, where the project already is.
  - Only an owner/admin of **both** organizations can clear the marker, so a destination admin can't declare a move finished while records are still in the source.
- **Explicit choices:** the preview lists:
  - counts;
  - who gains and who loses access;
  - project members and assignees outside the destination;
  - invitations that will be cancelled.

  Moving needs a tick for each kind of person outside the destination. No one is invited or added automatically.
- **Ids, dates and links are kept:** documents are updated in place. Only `orgId` (and, by choice, `assigneeId`/`assignedBy`) changes.
- **Recovery:** if the app closes half way, the project page shows "This project is still moving from …" with **Finish moving**. Until then, records not yet moved stay where they were, readable only by the source organization, as before. Nothing is ever deleted except memberships that were explicitly removed.

**Alternatives rejected.**
- A Cloud Function or Admin SDK script: it needs a paid plan or administrator credentials, and doesn't meet "in the app".
- Copying the records to new ids: this breaks links, comments and history.
- Allowing `orgId` changes by any project manager: data could leave an organization without its administrators.

**Limitations (accepted).**
- Until a move finishes, source members can still **read** records not yet moved, as they could before the move started. Rules can't gate list queries on the project document, so this can't be closed without breaking queries. Nothing new is exposed, and the destination sees only what has moved.
- Records not yet moved can't be edited until the move finishes. An interrupted move therefore freezes the rest of the project until someone uses Finish moving.
- Only an owner/admin of both organizations can finish. If the mover loses a role and nobody else holds both, the move waits until one does, and nothing is lost in the meantime.
- Each task, comment and history write now reads the project document in the rules (`settled`), which is one more billed read per write.

**Consequences.**
- Rules change: deploy before merging the app.
- `validProject` gains two optional fields (`moveFrom`, `moveBy`). There is no data migration.
- A very large project may need several batches. Each batch stays well below Firestore's 500-write limit and the rules' lookup limits, and the halving retry covers the rest.

## ADR-015: Page panels keep the navigation; Tight display is a second rendering of the same board (December 2026)

**Context.** Task details and Edit profile opened as modal dialogs. On phones they covered the bottom navigation, so the only way out was the panel's own Back. Lists of hundreds of tasks needed a denser view than the Organization → Project → Task tree.

**Decision.**
- Screens that have their own address (task details, Edit profile) open as **page panels**: a `<dialog>` opened with `show()` instead of `showModal()`. They sit above the content and below the navigation, and the content underneath is made `inert`, so there is still one title and nothing hidden to tab into. Esc, the panel's Back and the navigation all leave it. Transient dialogs (Add task, confirmations) stay modal.
- Back uses React Router's history index: with an earlier entry it goes back one step (scroll and state come back), otherwise to a fixed screen in the app. Unsaved edits register with `src/lib/unsaved.js`, and the navigation, Back links and panel Close ask before discarding them. Browser Back is not intercepted (`HashRouter` has no blocker).
- **Tight display** is a preference, not a new data path. `flatRows()` flattens the board that `buildBoard()` already built, so filters, sorting and counts are the same in both displays and no query, listener or rule changed. It renders as an ARIA table of CSS grid rows, so a whole row can be one tap target. Rows are paged 150 at a time with "Show N more"; nothing is dropped silently.
- The preference is stored under `many-hands-display:<uid>`. That key deliberately doesn't start with `mh-`, so logging out (ADR-006) keeps it: it is a display choice, not personal data, and it is keyed by account, so another account on the device never reads it.
- Include done on Today uses only stored fields. A finished task with a past date counts as "today's" when its `updatedAt` is today, because there is no separate completion timestamp.

**Consequences.** No schema, rules or data change. Scaling is unchanged: every organization's tasks are still loaded by one listener each (as before), so a very large organization costs the same reads in either display. Tight display only reduces what is drawn.

## ADR-016: Project short labels; profile photos as rules-protected Firestore thumbnails (December 2026)

**Context.** Tight display's Proj column needed something shorter than a project name, and people asked for profile photos. Who may see a person (their directory card) is decided per organization in Firestore rules. A first version kept photos in Cloud Storage. Review showed that any member allowed to read a file can call `getDownloadURL()` and get a link that **never expires, works without signing in, and can't be revoked from the app** (only in the Firebase console, or by deleting the file). Storage rules can't tell that call apart from an ordinary read. So copied links would bypass the membership rules, and only a backend (Cloud Functions or signed URLs) could prevent it. Storage also needed the Blaze plan.

**Decision.**
- `projects.shortLabel` is optional and uses the organization label's format and validator (`validShortLabel()`). It is a display value only: not unique, not an identifier, no backfill. Empty input removes the field.
- A photo is a **128×128 JPEG of at most 15 KB, stored as base64 text in Firestore** (20,000 characters at most, checked by the rules). The phone crops, resizes and re-encodes it, which also drops location and other metadata.
  - `profilePhotos/{uid}` is the owner's private copy (the source for organizations joined later).
  - `orgPhotos/{orgId}_{uid}` is one copy per organization, because the rules can check one named organization but can't ask "do these two people share any organization". Personal workspaces get none.
  - The profile and each directory card keep only `photo`, a version number, so lists know a photo exists without loading it.
- **Every view is checked by the rules when it happens.** An organization copy can be read by a single-document get only (no queries), by an active member of that organization, while the photo's owner is also a member. There is no URL to copy: the app shows the image from the data it read (`data:` URL), so nothing outside the rules can serve it.
- **Revocation.** Leaving or being removed from an organization deletes that organization's copy in the same batch as the membership. Even if a copy were left behind, the read rule fails as soon as either person stops being a member.
- **Ownership and cleanup.** Only the person writes their photo. The person, or the organization's owner/admin, may delete an organization copy, so removals and moderation can clean up. Saving, removing and copying are single batches: they happen completely or not at all.
- **Caching.** The app reads each photo once per version per visit and keeps it in memory only. It drops an organization's photos when that organization leaves the list, and clears everything on sign-out, which also wipes Firestore's offline copy (ADR-006). A refused read isn't cached, so the next view asks the rules again.

**Alternatives considered.**
- Cloud Storage with `getBlob` instead of download links: the app would hold no links, but any member could still mint a permanent one. Rejected.
- Cloud Storage behind a Cloud Function or signed URLs: full enforcement, but needs Blaze, a deployed backend and more upkeep. Rejected for now.
- Full-size images in Firestore: too big for lists. Thumbnails are enough for avatars.

**Consequences.**
- No Storage, no Blaze, no CORS: the photo cost is ordinary Firestore usage. That is about 13–20 KB per copy, one read per photo per visit, and one write per organization when saving.
- **Accepted caching limits** (owner's decision, December 2026: the app serves people who know each other, and no infrastructure is added only to prevent copying):
  - A member allowed to see a photo can save it, and anything already downloaded or cached can't be recalled. The rules stop *new* reads after access ends; they don't erase copies.
  - On a device, a photo stays in that tab's memory until the tab reloads or signs out. Leaving or being removed from an organization drops that organization's photos at the next update of the membership list.
  - Firestore's offline copy can still show a photo while the device is offline, until it reconnects or signs out (sign-out wipes it, ADR-006).
  - A changed photo replaces the old one on other screens when they next load that person's card (the version number changes); an old copy may show until then.
- This reverses an earlier requirement ("no blobs in Firestore") for these small thumbnails only, with the user's agreement.

## ADR-017: Invitations in Messages; composing; calendar ownership; screens start expanded (December 2026)

**Context.** Invited people had to be sent a link by hand, and many never found the Invitations page. Messages had no way to start a conversation except from a member's profile. The calendar didn't say whose items were whose. The task screens started collapsed, which hid everything on arrival.

**Decision.**
- **Invitations are delivered in Messages, from the existing data.** No new collection and no mail. The app queries `invites` where `email == ` the signed-in account's verified email: the rules already allow exactly that and nothing wider, so nobody can see an invitation meant for someone else. Until the email is confirmed nothing can be read, and Messages says so with an "I've confirmed it" check. Invitations count towards the Messages badge and are shown as **Invitation** cards (text label and accent edge), never as conversations.
- **Actionable** means pending, unexpired, and still granting something (not yet in that organization, or a project not yet joined) (`src/lib/invitations.js`). Repeats for the same organization and project show once (the newest; its role is used). Accepting uses the existing `acceptInvite` and marks the older duplicates accepted in the same batch, so inviters don't see stale "pending" rows. **Decline** is new: the invitee may set `pending → declined` (rules), together with duplicates.
- The old acceptance code treated "can see the project" as "is on the project" and could skip creating the project membership, which the rules then refused. It now checks the real project role.
- **Composer.** The + on Messages lists only people in the member directories this account may already read (shared organizations), and sends with the existing conversation functions; the conversation id is fixed by the two uids, so writing again continues the same thread.
- **Calendar ownership.** "Mine" = tasks assigned to me, the same rule as My tasks. Projects are never "mine" (they have no assignee). **All** is what the app has already loaded for this account. Mine is highlighted (bold, solid edge, "Yours" badge); others are gray with a dashed edge, so color isn't the only cue. The filter lives in the address (`?who=mine`), alongside the month and day.
- **Expansion.** A view now has a default for projects too (`projectsOpen`), so "expanded" stays expanded when more organizations or projects load. Today, My tasks and All Tasks start fully expanded (supersedes ADR-013's collapsed start); the three-step button cycle is unchanged.
- **Naming.** The Projects tab is **All Tasks** (projects remain the concept and the route `/projects`); People is **Members** (route `/people` kept); the assignee column is **Member**; the hierarchy column is **Org > Proj > Tasks**. The sidebar's second link with the user's name is gone; **Me** remains.
- **Creating** is three visible buttons on the three task screens: Add task (action color), Add project (orange), Add organization (blue), each opening the existing form in a dialog. Invite member keeps its own button on All Tasks.

**Consequences.** One small rules change (decline); no indexes, no schema migration. A person still has to confirm their email (Firebase's own verification) before invitations can be read: that is the privacy boundary, not an invitation email.


## ADR-018: Three roles (Owner, Administrator, Viewer); traditional edit forms; uniform comments; confirmed deletes (December 2026)

**Context.** Editing rights depended on two overlapping systems: the organization role (owner/admin/member) and a per-project roster (manager/contributor), plus "assigned to me". People couldn't predict who could change what, and a project manager or contributor could edit content without any organization-level role. Task screens had a read view, then an "Edit details" step, then a second toolbar. Comments gave people with photos more prominence. Creation buttons asked for the parent again. Some destructive actions happened on one tap.

**Decision.**
- **Three organization roles.** Everyone in an organization is a *member* (the Members list). Their role is one of:

  | | Owner | Administrator | Viewer |
  | --- | --- | --- | --- |
  | See the organization's projects, tasks, members, comments | ✓ | ✓ | ✓ |
  | Add, edit (own) and delete (own) comments | ✓ | ✓ | ✓ |
  | Message members of a shared organization | ✓ | ✓ | ✓ |
  | Create, edit, archive, move projects; create, edit, delete tasks; change category and responsible member | ✓ | ✓ | – |
  | Edit organization name and label; invite viewers; cancel invitations; remove viewers; delete anyone's comment | ✓ | ✓ | – |
  | Promote a viewer to administrator | ✓ | ✓ | – |
  | Invite administrators; demote or remove administrators; any other role change; transfer ownership | ✓ | – | – |
  | Delete a project or organization | – (never) | – | – |

  Personal account settings (profile, photo, appearance) are each person's own. A Personal workspace's owner is its only member.
- **Stored values.** `orgMembers.role` is `owner`, `admin` or `viewer`. The legacy stored `member` **means Viewer** in the rules and in the app (`normalizeOrgRole`), so no one gains or loses anything from the rename, and no one is promoted to Administrator. New invitations and role changes write `viewer`. `invites.orgRole` accepts `viewer` and legacy `member` (any owner/admin), or `admin` (owners only).
- **Project roles grant nothing.** `projectMembers` rows (manager/contributor) are kept as history and are still written when an invitation names a project, but no rule or permission reads them for editing. A legacy "manager" or "contributor" with the Viewer role can only read and comment. Owners and administrators need no roster row: project creation no longer writes one.
- **Responsible member** may be anyone in the organization (any role); assignment remains separate from outside delegation (`delegatedTo`, ADR from PR #13).
- **Enforcement.** `firestore.rules` is authoritative: `canEditIn(orgId)` (owner/admin) guards project create/update, task create/update/delete and activity entries; comments need organization membership. The same checks are in `src/lib/permissions.js` and `src/assistant/plan.js`, so screens and the assistant refuse before writing.
- **Editing.** Owners and administrators open a task directly into **Edit task** (title once as a field, category segmented control, delegation, responsible member, description, dates, priority, Save and Cancel at the bottom). Nothing is written until Save; Save writes only changed fields in one batch with their history entries; Cancel discards. Viewers get a read-only **Task** screen with Comments. **Edit project** and **Edit organization** follow the same pattern; archive, move, invitations and members stay in the project page's *Manage project* area and on the organization page. Forms open over the originating screen (`backgroundLocation`), so returning keeps filters, expansion and scroll.
- **Comments** read "Name: text" with a subdued time, no avatars, identical styling for everyone (including the signed-in user, shown by name). Posting a comment is its own button, separate from Save/Cancel. History (activity) stays, folded under "History" below the form.
- **Optional help** sits behind small ⓘ buttons (click/tap/Enter, Escape or ✕ to close, an accessible name), not in paragraphs on edit screens.
- **Contextual creation.** Organization rows have **+ Project** (orange); project rows have **+ Task** (action color); the toolbar has **+ Organization** (blue). The parent is shown as "In …" and not asked again. Empty organizations and projects stay visible where the viewer may create in them.
- **Deletion.** Only tasks and comments can be deleted; every delete (and archive, remove member, cancel invitation, leave organization) goes through a confirmation naming the item and its consequences, with Cancel focused, and stays open with an error if it fails. A task delete removes only the task document: its comments and history are not cascaded (they remain, unreachable from the app). **Projects and organizations cannot be deleted** (rules: `allow delete: if false`); projects are archived. *Proposal, not implemented:* a project/organization delete would need a server-side (Admin SDK) job to remove contained tasks, comments, activity, memberships, invitations and photos atomically; client-side batches can't do that reliably within the 500-write limit and rules.

**Update (final decisions for PR #16).**
- **Administrators promote viewers.** An owner or administrator may change a viewer (or legacy `member`) of their organization to administrator: Members → "Make administrator", confirmed first. Rules: a new `orgMembers` update branch (`isOrgAdmin`, not their own record, role only, `viewer`/`member` → `admin`); `promoteToAdmin` in `src/services/orgs.js` checks the same before writing. Demoting or removing administrators, inviting administrators and anything about the owner stay owner-only. Nobody is promoted automatically.
- **Tight display is the same tree.** Today, My tasks and All Tasks use the same Org > Proj > Tasks tree in both displays: the same heading, three-step expansion button (starting at Collapse All), triangles, + Project / + Task, Edit and Delete. Tight display only tightens spacing and type (`[data-display='tight']` CSS); short labels appear there as a small tag beside the name. The separate flat table (`FlatBoard`) is gone; this supersedes the earlier Tight-display exceptions (ADR-015's flat rows, no expansion button, no task actions).
- **Personal list from Me.** Me shows **Create Personal list** for anyone without one (including people in no organization), using the same duplicate-safe `ensurePersonalTasks` as the getting-started screen (fixed ids; the rules refuse a second create). Once it exists, Me links to it (**Open Personal list**). Privacy is unchanged: only its owner can read it.
- **No cascading deletion** in this release: projects and organizations still can't be deleted; archiving and the task/comment deletes stay confirmed.

**Update (focused lists and + Member).**
- **Today and My tasks hide empty rows.** Both screens build their tree with `focusedBoard` (src/lib/board.js) from exactly the tasks their filters select (`todayFor` / `myTasksFor` in src/lib/today.js): a project only if it holds such a task, an organization only if it holds such a project. The earlier `keepEmpty` option (empty parents kept for their creation buttons) is removed; All Tasks remains the place to see every organization and project. Today's date rules are unchanged. My tasks lists only tasks assigned to me in every category (Waiting and Delegated no longer include follow-ups I created or assigned to others; All Tasks has those).
- **Tight display has no Mark done** on task rows (Today and My tasks); Edit and Delete stay. Completion and task data are unchanged.
- **Members: + Member per organization.** `AddMemberHere` (src/components/Invite.jsx) opens the same `InviteForm` for that organization in a dialog, only where `canInvite` allows (the rules agree). The global + button is gone. `peopleByOrg` takes `keep`, so organizations where one may invite stay listed with nobody else in them or no search match. Members now uses the same tree in Tight display (the flat Org | Member | Role table and the remaining flat-table CSS are removed).

**Consequences.**
- Rules must be deployed before the app: the new app writes `viewer`, creates projects without a roster row and lets administrators create tasks without project membership, which the previous rules refuse.
- Old cached apps keep working for owners and administrators. Former contributors/managers with the Member role see their edits refused ("You don't have permission…") until an owner makes them Administrator; old apps show the `viewer` role without a label until they update.
- An optional, dry-run-by-default script (`scripts/migrate-member-to-viewer.mjs`) renames stored `member` to `viewer`; it changes no one's powers and is not required. Run it only after the new app is live.
