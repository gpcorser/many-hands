# Development journal

## 2026-12-17: Organizations, projects and the Today screen

### Starting point
- React 19 + Vite, Firebase Auth (email/password), Firestore with persistent offline cache, PWA via `vite-plugin-pwa`, GitHub Pages deploy, plus a Cloudflare Worker for the optional AI assistant.
- One community: every signed-in account could read every member, issue, task and comment.
- Baseline: 50 unit tests and 74 rules tests passed. `tests/chat.rules.test.js` existed but wasn't in `npm run test:rules`, so it was added.

### Decisions (details in `architecture-decisions.md`)
1. **Issues became projects, keeping their ids.** That was the smallest change that gives the plain-language model "projects contain tasks" and keeps every relationship intact.
2. **Membership is stored as documents with predictable ids**, so the rules can check access cheaply. Project access needs org membership too, which makes removal from an org a single action that revokes everything.
3. **Profiles became private.** People see each other through a "directory card" copied onto each org membership. The rules can't answer "do we share any organization?", but they can answer "are we both in *this* one?".
4. **Invitations without a server.** The rules require a verified email, an expiry date and a one-time status flip. Adding Firebase credentials to the existing Worker would have created a powerful backend with a much larger attack surface.
5. **The service layer takes `db` as a parameter.** That one choice lets the emulator tests call the exact functions the screens use.

### Things that went wrong, and what they teach
- **My own test was wrong, not the rules.** A "second person can't claim a taken task" test failed because the second person was a *manager*, and managers may reassign tasks. Lesson: when a security test fails, check the test's assumptions before loosening a rule.
- **`withSecurityRulesDisabled` doesn't return the callback's value.** The migration test's storage adapter had to capture results in a variable.
- **A listener race on brand-new memberships.** Firestore fires listeners immediately with *pending local writes*. The app saw "I'm in this new org", subscribed to the org before the server had committed it, and got `permission-denied`. A refused listener never restarts, so the new org silently never appeared. The Playwright UI test caught it; the rules tests could not have. Fix: membership listeners ignore snapshots with pending writes (which needs `includeMetadataChanges`, or the confirming snapshot never arrives), and keyed listeners retry a refused subscription twice.
- **Nested `<Routes location>` isn't allowed inside a matched route** in React Router 7. Switched to the standard "background location" modal pattern: the task panel layers over whichever page opened it.
- **Narrow phones (320px)**: the "Messages" tab label broke mid-word because the global `overflow-wrap: anywhere` reached it. The Done button also wrapped below the task title. Both were fixed with targeted CSS.
- **Windows-only test cleanup failure**: Playwright's trace screenshots hit `EBUSY` file locks. Traces now run only in CI.

### Tests
| Suite | Command | Result |
| --- | --- | --- |
| Unit (dates, filters, phone, forms, health, chat contract, Today/person selectors, permissions) | `npm test` | 62 passed |
| Firestore rules, chat rules, org/project/invite rules, migration (emulator) | `npm run test:rules` | 78 passed |
| UI workflow in Chromium (Pixel 7 emulation + 1280px desktop) | `npm run test:e2e` | 6 passed (3 scenarios × 2 sizes) |
| Production build | `npm run build` | succeeded (the existing >500 kB chunk warning remains; it is mostly the Firebase SDK) |
| Migration CLI against the emulator | `npm run seed:emulator`, then `npm run migrate` (dry run, refused apply, apply, validate) | worked as designed |

I also captured screenshots of every screen at 320, 390 and 1280px wide in light mode, and at 390px in dark mode. No console errors and no horizontal overflow were found after the fixes above.

### Known limitations
- **No notifications of any kind.** "Need help" is only visible in the app.
- **Many Hands sends no invitation email.** The inviter copies a link. The invitee must verify their email (Firebase's built-in verification email).
- **Owner transfer and organization deletion are not built.** Projects are archived, never deleted.
- ~~Private messages were not tied to a shared organization.~~ Fixed in the release-safety review below.
- **Activity is written by the client** in the same batch as the change. The rules make it append-only and written as yourself, but a member could add a misleading note in their own name. It is a shared log, not a tamper-proof audit trail.
- **Org owners and admins can see project names** (not tasks) for private projects in their organization, so they can manage them. Joining a project to see its tasks is visible on its member list.
- **The `COMMUNITY_NAME` constant** in `src/firebase.config.js` is no longer used.
- **Real devices still need checking:** iOS Safari, on-screen keyboards, installation, screen readers (see `manual-test-checklist.md`).

### Environment notes for students
The Firestore emulator needs **Java 21+**. On this machine, a portable JDK 21 was unzipped and put on `PATH` for the session only. Playwright can use the bundled Chromium (`npx playwright install chromium`) or an installed Chrome (`PW_CHANNEL=chrome`).

## 2026-12-17 (later): Release-safety review

Reviewed before any production migration or deployment. Nothing was pushed, merged or deployed.

### Findings and fixes
1. **The migration could overwrite a due date.** The first version rewrote `dueDate`/`followUpDate` from the copy it had read moments earlier. If someone changed a due date in the old app during the run, that change would have been lost. Now the migration writes only fields the old app never touches.
2. **Records created in the old app after the migration started** would have stayed hidden after go-live. Added a `--content-only` catch-up run for after the rules deploy. It deliberately never adds people, because anyone who signed up in the gap must be invited, not swept in.
3. **A task deleted mid-run** made a whole batch fail. Failed batches are now retried one write at a time, and missing documents are skipped and reported.
4. **Rollback lost later edits.** It restored the whole backup. The default rollback (`undo`) now removes only what the migration added, and maps the new status *Waiting* to *In progress* so the old app can edit those tasks again. `exact` mode is still available.
5. **Deploy order.** The two deploy workflows are independent. Each mixed state was tested: old rules + migrated data (`tests/release-gap.test.js`, loading a copy of the old rules in `tests/fixtures/`), and old app + new rules. The new app with the old rules was checked in Chrome, after adding a "being updated" screen instead of an empty first-run screen.
6. **Old cached PWA.** The production build registers its service worker with no reload hook, which I confirmed by building `main`. One "close and reopen" is needed this time. From this version on, `registerSW({ immediate: true })` reloads onto new versions.
7. **Private messages.** No contact details could leak, but anyone holding a uid could message without a shared organization, and could probe whether two others had talked. Conversations now carry an `orgId` that both people must currently share. Old conversations are preserved and re-linked on their next message (or become read-only).
8. **Credential separation.** The migration CLI refuses `demo-` projects without the emulator, real projects with the emulator set, production without a key, and backup folders inside the repo other than the ignored `migration-backups/`.
9. **One-command preview** (`npm run preview:local`) with a Java check. While testing it, I found the check reported Java missing when it was installed, because `java -version` prints to stderr. Fixed.

### Tests after the review
| Suite | Result |
| --- | --- |
| `npm test` | 62 passed |
| `npm run test:rules` (now including chat, migration with CLI round trip, and release-gap under the old rules) | 95 passed |
| `npm run test:e2e` | 6 passed (now includes messaging and the removal → read-only check) |
| `npm run build` | succeeded |
| `npm run preview:local` | started, seeded, migrated, served the app (HTTP 200) |

## 2026-12-17 (evening): Release path and acceptance accounts

### Decisions
- **The current records are disposable test data**, so the release uses **clean initialization** rather than the migration (`docs/migration.md`, section 0). The organization "George Corser" is created in the app after go-live. The old records stay untouched and unreadable. The migration tool and its tests stay in the repository as a documented alternative.
- **Acceptance accounts:** `gcorser@gmail.com` (organization owner) and `gpcorser@svsu.edu` (organization admin). Both manage both test projects. The emulator gives them `password123`; live passwords are never set or stored by this project.

### Changes
- **The migration dry run reports access gaps:** with `--project-access owners`, it lists each person assigned tasks in a project they won't be able to open. It also gained two read-only options, `--find-uid <email>` and `--backup-only`. These were prepared before the clean-initialization decision.
- **`scripts/starting-org.js`** builds the starting organization through the app's own services, signed in as each person, so the real rules check every write. The emulator seed (`npm run seed:emulator`, used by `npm run preview:local`) and `tests/starting-org.test.js` share it.
- **The preview** now starts with the two acceptance accounts, a synthetic ordinary member (`sam@example.com`, one project only) and a synthetic outsider (`olive@example.com`). It no longer runs the migration.
- **`tests/starting-org.test.js`** (synthetic accounts): both administrators manage both projects; the member sees only their project and can't manage, invite, assign or change roles; an admin can't change roles (only the owner can); an outsider sees nothing; old records stay unreadable and unchanged.

### Checked in the browser (preview)
I signed in as each of the four accounts at phone size. Each saw exactly the projects listed above, with no console errors.

### Finding
The "Deploy Firestore rules" workflow has never run in gpcorser/many-hands. It needs the `FIREBASE_SERVICE_ACCOUNT` repository secret. If that's missing, the rules are deployed once by hand with `npx firebase login` (see `docs/migration.md`, section 0).

## 2026-12-17 (night): Release, and the rules workflow's wrong project

### Release (clean initialization)
- The reviewed rules (commit b3ab80a) were deployed to `many-hands-7ebea` with the Firebase CLI, then PR #1 was merged (91b808a, with the same tree as b3ab80a). "Deploy to GitHub Pages" succeeded. No old records were deleted.
- "Deploy Firestore rules" ran on the merge, passed its tests, and failed at Google sign-in because `FIREBASE_SERVICE_ACCOUNT` doesn't exist. The CLI had already released the identical rules file.

### Finding
That workflow took the project id from `src/firebase.config.js` with a pattern that matched only single-quoted values. The only single-quoted `projectId` there is in the **commented-out** class config, `tasks-f16b8`. With a working secret, merges would have deployed these rules to the wrong project.

### Fix
- The workflow is **manual only** (`workflow_dispatch`, with a typed confirmation) and names `many-hands-7ebea` explicitly. Its first step fails if the target or the confirmation isn't `many-hands-7ebea`, or if the secret is missing.
- `tests/deploy-workflow.test.js` (in `npm test`, so in CI) checks the triggers, the explicit target, the check's position before credentials and deploy, that no other project id appears, and, in bash, that the check refuses a tampered target. All four structural tests failed against the old workflow.
- The CLI procedure is in `docs/deploying-rules.md`.

## 2026-12-18: Organization-wide visibility, Projects board, short labels, Messages badge

### Why
Organizations wanted one overview of everything going on. The project-private model (ADR-002 before this change) hid sibling projects from ordinary members, and even org owners couldn't read tasks without joining. **Organization-wide visibility now replaces it** (ADR-009). Editing rights did not change.

### Changes
- **Rules:** `canReadOrg(orgId)` lets any current org member read projects, project rosters, tasks, comments and activity. Writes are unchanged. Orgs accept an optional `shortLabel` (`^[A-Za-z0-9]{1,10}$`), settable at creation and by owners/admins later, and removable.
- **Data layer:** one listener per organization each for projects, rosters and tasks, replacing the per-project listeners. Refused organizations end in an error state, never endless loading. If every org's task query is refused (new app, old rules), the app shows "being updated".
- **Projects:** a dense board grouped by organization (`src/lib/board.js`). It has a table from 640px and two-line rows on phones. Every row names its project, projects with no tasks stay listed, and done tasks show on request. It also has search, sortable headings that keep organizations together, triangles that remember collapse per person, and New project / New organization / Invite people buttons.
- **View-only state:** "You: Can view" on projects you aren't on, with no Add task, Take, or comment box. Org owners/admins can join. Today's "Needs someone" and the Add task picker offer only projects you're on. The assistant refuses actions on view-only tasks.
- **My tasks:** the tabs are Open · Waiting · Delegated · Done. The old "I assigned" view was renamed, with the same filter.
- **Messages badge:** counts conversations awaiting my reply, from the existing summaries. It is hidden at 0, capped at 99+, and has an accessible name.
- **Invitations:** the confirmation says "Nothing has been sent", and **Copy link** was added.
- **Preview data:** sample organizations ALNO and MLEHOA (the owner isn't in MLEHOA), a personal list GCP, and a message from Sam so the badge shows.

### Bugs found while testing
- Creating an organization closed whichever panel was open when the save finished, including a "New project" form opened in the meantime. Fixed: it closes only its own panel.
- The organization settings form remounted on save (its key included the label), which lost the "Saved." confirmation. Fixed.
- Selects wrapped in their `<label>` got the selected option in their accessible name. The new selects use `htmlFor`.

### Tests
`npm test` (unit, including the board, badge and short-label rules), `npm run test:rules` (emulator, including `tests/release-visibility.test.js`: new app on the live rules, and old app on the new rules), `npm run test:e2e` (Chrome at phone and desktop sizes), and `npm run build`. I also took screenshots at 320, 390 and 1280px in light and dark for the owner, a member and an outsider. They showed no sideways scrolling and no console errors.

### Not changed
No production data or rules were touched. Deploy the rules before merging; see `docs/deploying-rules.md`, "Release: organization-wide visibility".

## 2026-12-18 (later): Release of organization-wide visibility
The Firebase CLI couldn't reach `firebase.googleapis.com` / `firebaserules.googleapis.com` from this network (Node's TLS connections were reset; curl and `firestore.googleapis.com` worked; no proxy). The reviewed `firestore.rules` from commit 2a5da04 was published by hand in Firebase console instead, then PR #3 was merged and GitHub Pages deployed it.

## 2026-12-19: Explicit status, read/unread messages, shared-organization labels

### Why
- Status changed as a side effect (updates set In progress, Need help set Waiting) and lists used an unlabeled checkmark.
- "Awaiting your reply" kept the badge on after reading; people wanted ordinary read/unread.
- On a person's page you couldn't tell which organization you were looking at them in, or what else you share.

### Changes
- **Status (ADR-011):** a four-button Status selector; updates, comments and help leave status alone (Waiting only by choice); **Mark done** on rows; history records old → new; **Undo** that refuses if anyone changed the task since. Edit details no longer has a status field. The assistant's undo uses the same check.
- **Messages (ADR-012):** private, synced read states in `chatReads/{uid}/conversations/{id}`; unread badge from summaries only; opening reads what's shown; Mark read / Mark unread; concurrent arrivals stay unread; historical conversations included. One rules block added.
- **People:** "In X" and "Also in" short labels for other shared organizations (never personal ones or ones you're not in). Links from People, Org, a project roster and a task carry the organization.

### Bugs found while testing
- At 320px "In progress" broke mid-word in a four-column selector. It now uses two rows below 370px.

### Tests
`npm test` (adds `status`, `people`, read/unread contract tests), `npm run test:rules` (adds `status.rules`, read/unread in `chat.rules`, `release-unread`), `npm run test:e2e` (Chrome, phone and desktop: status selector, Undo, update/help keeping status, two-browser read/unread), `npm run build`. Screenshots at 320, 390 and 1280px, light and dark: no sideways scrolling, no console errors.

### Not changed
No rules deployed, no merge, no live records read or changed.

## 2026-12-19 (later): Compact Projects header, entity colors, a quieter Today

### Why
- On a phone the Projects page spent its whole first screen on controls: two "Projects" titles, three buttons, the search box, a checkbox, expand/collapse links and sort chips. At 320px no task row was visible.
- Organizations and projects looked like every other green link, so rows were hard to scan.
- Today mixed "what's due" with planning lists (Next up, Needs someone) and an Add task button.
- The assistant button floated over the bottom of lists and next to row actions.

### Changes
- **Projects:** one bar with the only "Projects" heading, a search icon, a **View** menu (include done/archived, Expand all, Collapse all, phone sorting) and a **More** menu (New project, New organization, Invite people when allowed). Small chips show a non-default view and reset it. Phone rows stay two lines; long project and person names end in "…".
- **Colors:** blue organizations and orange projects through shared tokens and `OrgName` / `ProjectName`, in light and dark, everywhere they're named.
- **Today:** only overdue, due today and follow-ups due.
- **Project settings:** the organization, read-only, above the name.
- **People:** "Also in" labels are 44px blue buttons; a tap shows the full name.
- **Assistant button:** moved into a reserved slot (top bar on phones, a kept-clear gutter on desktop).
- **Removed:** the project-move tool and its tests and docs. Moving "2004 Arthur" was dropped; the tool was never run against live data and no live records were inspected.

### Bugs found while testing
- Calendar project entries showed a blank title (`item.title` instead of `item.name`). Fixed.
- Board rows stayed highlighted after a tap on touch screens (`:hover` sticks). Hover is now limited to devices that hover.
- A long assignee name ("George Corser (SVSU)") made phone rows three lines. They truncate now.
- The read-only field's dashed outline didn't render (it styled a border that wasn't there). Fixed.

### Tests
`npm test`, `npm run test:rules`, `npm run test:e2e` (updated for the menus; adds checks for Today, a single Projects heading, keyboard menus, the read-only organization field and computed entity colors) and `npm run build`. Before/after screenshots at 320×640, 360×740 and 390×844 (light and dark) and 1280×800.

### Not changed
Rules (the pending `chatReads` block from the previous entry is still unpublished), data, IDs, and the access model. No deploy, no merge.

## 2026-12-21: Compact screens, Organization → Project → Task tree, help buttons

### Why
- Most screens said their name two or three times (tab, top bar, page heading, sometimes a greeting), so on a 390px phone the first real row started 200–500px down.
- The Projects board listed every task at once; with a few organizations it was a long scroll before reaching the one wanted.
- Long explanations sat on screen permanently, and a few labels called one person "they".

### Changes
- **One title per screen:** a shared `PageBar` (sticky on phones) replaces `TopBar`/`PageHead`. Detail screens get a ‹ back button and a short context line (project → its organization, organization → "You: Owner", person → "In Alano Club"). No greeting on Today.
- **Projects tree:** organization rows only at first; a triangle button opens an organization's projects, another opens a project's tasks. Names open their pages. Open organizations and projects are stored separately per account on the device (`mh-tree-orgs:<uid>`, `mh-tree-projects:<uid>`). Expand all / Collapse all sit above the tree. Search opens matches' ancestors without touching the saved state, and clearing it restores that state. Sorting applies per level (organizations, projects within an organization, tasks within a project). Desktop shows a compact table (Task · Person · Status · Due).
- **Today:** a short date in the bar, a calendar icon on phones, no "Due Today" badge under "Due today", no extra links.
- **My tasks:** count in the bar, compact Add task (icon-only below 420px), no "Show" label.
- **Me:** a compact profile card and one row per organization (blue name, role, ›).
- **Organization page:** name once, compact switcher, "Name · Role" rows, an **Invite member** button that opens the form, "Pending invitations" with a count.
- **Help buttons** (`InfoTip`): tap/click/Enter opens, a second tap, Close or Escape closes; the text is always the button's accessible description. Errors and confirmations stay on screen.
- **Wording:** "Member email", "Project (optional)", "the recipient", "Only <name> or a project manager can change it", "Called the caterer…".
- **Seed script:** dates used UTC, so after 7 pm Eastern "today's" follow-up was seeded as tomorrow. It uses the local date now.

### Measurements (seeded emulator, 390×844 light; first content row, px from top)
Today 199 → 101 · My tasks 350 → 133 · People 225 → 65 · Messages 384 → 65 · Me 491 → 258 · Organization 332 → 117 · Project 499 → 322 · Projects 111 → 113 (now three organization rows, and Expand all shows 19 rows in view versus 8 before). At 320×640 the same screens improve by similar amounts; Projects starts at 113. No sideways scrolling at 320, 390 or 1280, light or dark, or in a 150% zoom reflow check (213×427).

### Bugs found while testing
- Messages list: at 390px a long name wrapped one letter per line next to the time. The time moved under the name.
- At 150% zoom My tasks rows squeezed text to a letter per line; rows now keep a minimum text width, and bar titles wrap whole words while actions move below.
- The bottom navigation labels overlapped below 300px; the bar scrolls sideways there instead.
- "+Organization name…" toggles had lost the space after "+".

### Tests
`npm test` (99 passed, 1 skipped; the board model tests were rewritten for the tree), `npm run test:rules` (129 passed), `npm run test:e2e` (10 passed: a new tree test covering expansion levels, counts, reload, Expand/Collapse all, search restore, sorting and help buttons by touch and keyboard; a new test for one title and no repeated headings on every screen) and `npm run build`.

### Not changed
Firestore rules, data, schema, IDs and the access model. No deploy, no merge. Still to do on real devices: OS-level large text, VoiceOver/TalkBack, the on-screen keyboard with the sticky bar, and the installed PWA.

## 2026-12-22: Task trees on Today and My tasks, People by organization, Personal by default

### Why
- Projects showed Organization → Project → Task, but Today and My tasks were flat lists that repeated the project and organization on every row.
- The global Add task used the last-used or first-listed project, so a private note could land in a shared organization.
- Projects remembered its expansion forever, so after a Collapse all, the next visit started with nothing visible.

### Changes
- **Shared tree** (`board.js`, new `TaskTree.jsx`). Today, My tasks and Projects use one model: organizations open, projects closed, tasks hidden, then Expand all / Collapse all.
- **Today:** one row per task, with badges for each reason (Overdue · date, Due today, Follow-up), Mark done with Undo, and only groups with a due task.
- **My tasks:** each tab is grouped the same way, keeping Mark done, Undo and Take it.
- **Remembered views:** Today and My tasks each keep their own view per account on the device.
- **Projects:**
  - It always starts from the navigation with organizations open and projects closed. Back from a project or task restores the tree and scroll position (in-memory visit, per account).
  - "Include done" is a visible checkbox. Archived projects are a separate More-menu choice with their own chip.
  - The Sort by menu is gone; desktop column headings still sort.
- **People:** grouped under each shared organization (blue headings, "Name · Role" rows). Search works within groups, and Personal is never shown.
- **Add task:** the global form starts in Personal → "Personal tasks" (reserved id `personal-<uid>-tasks`, created on first save, no duplicates). It has explicit Organization and Project fields, a stale project can't be saved, and inside a project the form shows that project read-only. "Start my private list" uses the same default project.
- **Rules (stricter only):**
  - no invitations to, acceptances into, or extra project members in a Personal workspace (checked from the id);
  - the `personal-…` project ids are reserved for each owner's default project.

### Tests
- `npm test`: 110 passed (new: Today eligibility with no duplicates, My tasks tabs, tree filters and counts, per-screen and per-account views, visit memory, People grouping, Add task destinations).
- `npm run test:rules`: 133 passed (new: concurrent Personal creation, reserved id, forged invitation into Personal, an ordinary organization named "Personal").
- `npm run test:e2e`: 12 passed (new: Today/My tasks trees and the Personal default; Projects entry view, Back restore, Include done vs archived; People grouping).
- `npm run build`.
- Screenshots at 320/390/1280, light and dark, plus a 150% zoom reflow check.

### Release
Rules first (`docs/deploying-rules.md`), then merge. The new rules only refuse things the app never does, so the current app works under them. No data changes.

### Not in this change
Moving a project to another organization comes in a separate PR that builds on this one.

## 2026-12-22: Move a project to another organization (builds on the task-tree change)

### Why
Projects started in the wrong place (a Personal list that grew into a club project, or the wrong organization) could only be recreated by hand, which loses comments, history and links. The rules refused every `orgId` change, so even an owner of both organizations couldn't move one.

### Changes
- **Project settings → Move to organization:**
  - It is offered only to an owner/admin of both organizations (or the Personal owner), never into another account's Personal workspace, and never for "Personal tasks". Personal is always offered, marked "(new)" until it exists.
  - The preview shows source → destination, counts (tasks, comments, history, memberships), who gains and who loses access, and project members and assignees outside the destination.
  - Pending invitations are cancelled. No one is invited automatically.
  - Each kind of person outside the destination needs an explicit tick. Progress ("Moving… n of m") is shown.
- **Interrupted moves:** the project page says "This project is still moving from …" with **Finish moving**.
- **Service:** `src/services/transfer.js` (two steps, batches of ≤200, retry in halves, re-reads each pass). **Pure logic:** `src/lib/transfer.js` (destinations and preview).
- **Rules:**
  - a start-move path on projects (both admins, marker, no second move);
  - a "follows the project" path for project memberships, tasks, comments and history (`orgId` only, to the project's current organization, by an admin there; tasks may drop an assignee who isn't in the destination);
  - an accepted invitation must match the project's current organization;
  - history can't be deleted.
- **Layout:** once the app has loaded, adding an organization (a new one, or Personal created on the fly) no longer swaps the whole screen for "Loading…". Before, that remounted the page and closed open panels. The "New organization" title is now a `div` (it held a help button, which can't sit inside a `p`).

### Tests
- `npm test`: 119 tests, 118 passed and 1 skipped (the Windows-only deploy-workflow check, as before). New in `transfer.test.js`: destinations (a project manager alone gets none; never another account's Personal; default project stays; Personal offered before it exists), the preview, required choices and batching.
- `npm run test:rules`: 142 passed. New in `transfer.rules.test.js`:
  - authorization;
  - a full move, with consistency and visibility before and after;
  - explicit choices;
  - pending invitations;
  - follow-only rules;
  - two moves at once, and a comment written mid-move;
  - an interrupted move and its recovery;
  - Personal in and out;
  - 260 tasks and 260 comments.
- `npm run test:e2e`: 14 passed (phone and desktop). New: moving with a preview, into Personal, and finishing an interrupted move from the banner.
- Screenshots of the preview at 320 and 390 (light and dark), 1280, and 150% text. There is no sideways scrolling, and the move button stays disabled until both choices are ticked (with the keyboard too).

### Intermediate states (added after review)
- A test now stops the move before each commit in turn (batches of 2, then clearing the marker). At every stop it checks:
  - reads by source-only, destination-only, both-organization and outside accounts;
  - queries;
  - edits, deletions and role changes on records not yet moved;
  - comments whose organization doesn't match their task;
  - task creation in each organization;
  - who can clear the marker.

  Each stop is then resumed and checked for completeness.
- Other tests:
  - removed admins (destination role lost, or removed from the source) and every other account can't continue; another owner/admin of both can;
  - tasks created and edited in the destination between batches are kept.
- The review found three gaps, now fixed in the rules:
  - a source admin could change project roles on memberships about to move (for example, promoting someone who then arrives in the destination as a manager);
  - source-side edits and deletions on records not yet moved were still allowed;
  - a destination-only admin could clear the "still moving" marker while records were left in the source.

  Records not yet moved are now read-only, and clearing the marker needs an admin of both organizations.
- Each of the three fixes was checked by undoing it: the new tests then fail.
- `npm run test:rules`: 145 passed.

### Release
Rules first, then merge. The order is task trees (rules, merge), then this change (rules, merge). See `docs/deploying-rules.md`. No backend, no paid services and no data migration.

## 2026-12-23: Include done, clearing dates, Back with the navigation kept, Tight display (PR A)

### Why
- Today and My tasks had no way to see what was finished.
- Some phones' date pickers have no way to clear a date.
- Task details and Edit profile covered the bottom navigation, and Calendar had no Back.
- Projects search put its controls in a menu.
- Inviting and creating from Me went through another page.
- Long lists needed a denser view.

### Changes
- **Include done** (Today, My tasks): checkbox, off by default. On Today, finished tasks count only when their date is today, or when the date had passed and they were finished today, so the history doesn't flood in. On My tasks it applies to Open and Delegated, and is disabled with a reason on Waiting and Done. Counts and empty states follow.
- **Clear** buttons on every optional date (task due and follow-up in Add task and Edit details, project due date). They save `null`, which the rules already allowed.
- **Navigation:**
  - Task details and Edit profile are page panels that leave the navigation visible and usable (ADR-015). Calendar has Back.
  - Back uses app history, falling back to a screen in the app.
  - Unsaved edits are confirmed before leaving.
  - Fixed on the way: `.row-list` overrode the `hidden` attribute, so collapsing an organization on People never hid its members.
  - Page panels now run full height under the translucent navigation. Sized to `--nav-h`, they stopped 9px short of the shorter bar and a strip of the page behind showed through.
  - **Large text:** at 130% text and above on a 390px phone, Mark done (and Take it) was pushed off the right edge of Today and My tasks. That was already the case before this change. The title now has a 10em basis, which grows with the text size, so the button drops to its own right-aligned line when it doesn't fit. The Open/Waiting/Delegated/Done and Priority choices wrap onto more rows instead of overlapping, and a due date may wrap. Normal-size layouts are unchanged. Checked at 320 and 390px with text at 100%, 130%, 150% and 200%: every button is fully on screen and at least 44px tall, with no sideways scrolling. A new browser test fails on the old CSS and passes now.
- **Projects › Search:**
  - Order: filters (Include done, Include archived), then the field, then the status line, then results.
  - The two filters are independent. The More-menu archived toggle and its chip are gone.
- **People:** a + button opens Invite member in place, and Expand all / Collapse all are added. **Me:** New organization, New project and Invite members open their forms in place. The invite form moved to `src/components/Invite.jsx` and gained an organization picker limited to organizations the person may invite into.
- **Tight display** (Me): flat Org | Proj | Task | Person | Status rows on Today, My tasks and Projects, and Org | Member | Role rows on People. It is stored per account on the device.

### Tests
- `npm test`: new `tests/interface.test.js` covering:
  - Include done eligibility (no history flood, no duplicates);
  - the My tasks tabs;
  - flat rows matching the board's order and counts, with an empty-project placeholder;
  - preference isolation per account and with blocked storage;
  - the unsaved guard.
- `npm run test:e2e`: new `tests/e2e/interface.spec.js` (phone and desktop) covering:
  - Include done on Today and My tasks;
  - clearing dates, persisted after a reload;
  - the navigation staying usable over task details;
  - Discard / Keep on unsaved edits;
  - Calendar Back, with history and when entered directly;
  - Me and People opening the real forms;
  - Tight display on every list, remembered after a reload;
  - no sideways scrolling at 320px in both displays.
- Existing tests updated for the in-place invite form and the search status wording.
- Screenshots before/after at 390 and 320, light, dark, 150% text and desktop.

### Not changed
Firestore rules, schema, data, IDs and permissions. The project move, status/Undo and read/unread messaging are untouched.

### Limits
- Every organization's tasks still load in full, as before. Tight display reduces drawing (150 rows at a time), not reads.
- Browser Back with unsaved edits is not intercepted.
- Large text was checked with browser zoom, not the phone's own text-size setting. At 150% the Today row's Mark done button is clipped, the same as before this change.

## 2026-12-23: Project short labels and profile photos (PR B, builds on PR A)

### Why
- Tight display's Proj column clipped long project names.
- People wanted to recognize each other by photo.

### Changes
- **Project short label**: optional field in New project and Project settings, with the same format as organization labels. Tight display shows it, search matches it, and the rules validate it (`validProject`).
- **Profile photo** in Edit profile: Choose photo → preview → Save photo / Cancel, and Remove photo (confirmed). Shown in the sidebar, Me, People, organization and project member lists, task assignee, comments and Messages, with initials as the fallback.
- **Redesigned after review: Firestore thumbnails instead of Cloud Storage.** Storage download links never expire and any reader can create one, so they would bypass the membership rules. Photos are now 128-pixel JPEGs (15 KB at most) in `profilePhotos` and `orgPhotos`, read one by one through the rules and shown as inline data, never as links (ADR-016).
  - Removing a member, or leaving, deletes that organization's copy in the same step, and the rules refuse it anyway once either person isn't a member.
  - The in-memory cache drops an organization's photos when it leaves the list and is cleared on sign-out.
  - `storage.rules`, the Storage emulator and the setup notes for a bucket, billing and CORS were removed.
- **Firestore rules**:
  - optional `photo` number on profiles and on a person's own cards, including older profiles with an empty phone;
  - `profilePhotos` and `orgPhotos`: owner-only writes, size and shape checks, no queries, membership-checked reads, and owner or org-admin deletes;
  - optional `shortLabel` on projects.
- **Fixed on the way**:
  - Project settings remounted after every save (keyed on `updatedAt`), which closed the panel and hid "Saved.". It is now keyed on the project and refreshes its fields when the project changes.
  - Profiles saved before phone numbers became required (empty phone) failed every profile update, so saving a photo said "You don't have permission". The rules now allow a photo-only change on them.

### Tests
- `npm test`: `tests/labels-avatars.test.js` covers:
  - the label in Tight rows and search, and the label format;
  - photo ids, inline display and base64 encoding;
  - file checks and the square crop;
  - the photo cache: once per version, refusals retried, pruned when leaving an organization, cleared on sign-out.
- `npm run test:rules`: `tests/labels-avatars.rules.test.js` covers:
  - labels: format, not unique, who may edit and remove them;
  - photo numbers;
  - the private copy: owner only, size and type;
  - organization copies: members only, by single get, no queries, never Personal, banned accounts refused;
  - revocation as soon as either person leaves, and removal deleting the copy;
  - the app's batches for save, copy, leave and remove;
  - a failed save leaving nothing behind.
- `npm run test:e2e`: `tests/e2e/labels-avatars.spec.js` covers:
  - a label set, validated, shown in Tight display and found by search;
  - a photo refused when it isn't an image, previewed at 128×128, saved, seen live by a fellow member, removed back to initials, saved again, then gone for that member once the owner removes them from the organization;
  - every photo on screen being inline data, never a link.

### Not verified
- HEIC decoding on a real Samsung phone, and photo upload over a slow mobile connection.

## 2026-12-23: One expansion button, one toolbar line, aligned Tight display, People without me (UI only)

### Why
- Expand all and Collapse all side by side took a row of their own, and the pair didn't say what state the tree was in.
- Tight display's headings drifted right of their columns (up to 29px on desktop), because the header (12px text) and the rows (14px) each built their own em-based grid.
- People listed the signed-in account in every group.

### Changes
- **One button** above the organization → project → task trees (Today, My tasks, Projects). It reads the same open/closed state the triangles use (`treeExpansion` in `src/lib/board.js`), ignoring rows that can't open (organizations without projects, projects without tasks):
  - everything closed: **Expand**;
  - some of it open: **Expand all**;
  - every level open: **Collapse all**.
  - Expand and Expand all open every level; Collapse all closes every level. It is hidden when nothing can open.
  - It follows each triangle, the filters and the search. During a Projects search it acts only on what the search shows (the temporary set), so the remembered tree, the per-account screen preference, the Projects entry view and Back restoration are unchanged. Closing during a search now closes projects too, not just organizations.
- **People** has its own button: **Collapse** only while every group is open, otherwise **Expand**. During a search it also works on a temporary set and leaves the remembered groups alone.
- **One toolbar line**: Include done and the button share `.tree-tools` on Today, My tasks and Projects. It wraps at large text sizes instead of clipping. On Projects › Search, Include done and Include archived stay on their own line above the field, the result message sits right under the field, and the button comes after the message. Tight display keeps Include done without the button.
- **Tight display alignment**: `.flat` defines the columns once (`--flat-cols`), and the header and each row use them through CSS subgrid. Headings and cells are left-aligned, and the sort arrow comes after the heading's text, so the text doesn't move. The colors, clipping and full names for screen readers are unchanged.
- **People hides the signed-in account** (by account id, never by name) in both displays:
  - counts and search use the other members;
  - a group whose only member is me is left out;
  - with nobody else it says "No other members." and Invite member stays.
  - This is display only: memberships, member management, pickers, project rosters, profiles, permissions and self-assignment are untouched. The " (you)" suffix went with it.
- No Firestore rules or schema change.

### Tests
- `npm test`: `tests/ui-cleanup.test.js` covers:
  - the three labels;
  - triangle changes, and leaves not counting;
  - a project left open inside a closed organization counting as closed;
  - empty and no-match boards;
  - search with its temporary set (the remembered view untouched);
  - People's Expand/Collapse;
  - leaving out the signed-in account: counts, search, groups of only me, another account's view, and the default unchanged.
- `npm run test:e2e`:
  - label transitions on Projects (Expand → Collapse all → Expand all after one triangle → Collapse all);
  - the button during a search and after clearing it;
  - the filter line above the search field;
  - Include done and the button on one line;
  - People's Collapse/Expand, including after a group's own triangle;
  - neither the guest nor the owner seeing themself;
  - "No other members." with Invite member still there;
  - Tight headings lining up with every visible cell (long names, an empty project row, empty Person/Status cells), before and after sorting, at 320px and at 150% text.
- Screenshots of main and of this branch with the seeded emulator account: 320 and 390 light, 390 dark, 390 at 150% text, desktop light and dark. Measured heading-to-cell offsets went from 13–29px to 0, with no sideways scrolling anywhere.

### Not verified
- Alignment after "Show more" (more than 150 rows) was not exercised with real data. The added rows are in the same grid, so they use the same columns.

## 2026-12-23: Task input checks and clearer error reporting (diagnostics; cause of Radar's failures unconfirmed)

### Why
- An agent account (an organization admin and project manager) creating 84 weekly tasks got "You don't have permission to do that" on one week in each of four projects; the other 58 tasks were saved. The failing payloads weren't available, so the cause is **not confirmed**.
- In the emulator, 84 creates succeed sequentially, six projects at once, and all at once (`tests/task-create.rules.test.js`). Each failing project stopped at its first error, which fits something about that week's input or that project's state, not volume or timing.
- Firestore reports a refused write as `permission-denied` even when the reason is the content: a title over 120 characters, a description over 2000, a date not written YYYY-MM-DD, or an unknown priority or status. The app turned every such case into the permission message, so bad input looked like missing access. A quota error showed "Something went wrong".

### Changes
- `src/lib/taskInput.js` mirrors `validTask()` in the rules and adds no rule of its own. It never refuses what the rules allow, and it leaves access entirely to the rules.
  - `createTask` checks the task as it will be stored.
  - `editTask` checks the saved task with the patch applied, as the rules do. Fields it isn't given stay with the rules.
  - Bad content fails with `app/invalid-task` before anything is written, listing every problem (for example "Title is 143 characters; the limit is 120."). A bad value saved earlier is named as such.
  - Messages name the field and what it accepts (for example "Due date must be empty or a date written YYYY-MM-DD."), never the rejected value. Free text put into a date, priority or status field is therefore not repeated on screen, in the error object or in the console. Titles and descriptions are reported by length only.
- `src/lib/errors.js`:
  - own messages for `resource-exhausted` (usage limit), `unauthenticated`, `deadline-exceeded` and `aborted`;
  - `errorKind()` labels an error as permission, invalid, quota, auth, network, conflict or other;
  - `describeError()` returns `{ kind, code, message, detail, problems }` for logs and agents;
  - failed actions log their kind and code. Logs stay in the browser console; the app has no error-reporting service. (The app does talk to Firebase Auth and Firestore, and the optional assistant sends the chat messages typed into it; neither receives these logs.)
- No Firestore rules, schema or data change.

### Tests
- `npm test`: `tests/task-input.test.js` covers:
  - the limits and their messages, with every problem listed;
  - edits checked against the saved task, and against the ids alone;
  - error kinds and messages.
- `npm run test:rules`: `tests/task-create.rules.test.js` covers:
  - sequential and concurrent bulk creation;
  - each content problem: `app/invalid-task` from the service, and still `permission-denied` from the rules for a client that skips the service;
  - the assignee leaving, or the project moving, mid-run;
  - 15 create and 8 partial-edit cases where the validator's verdict must equal the rules' verdict;
  - an older task with a bad saved field;
  - access refusals that are still `permission-denied`.

### Not verified
- How Radar sends its requests. Its client isn't in this repository or on this machine. These changes help only if it calls `src/services/tasks.js` (directly, or through the web app). A client writing to Firestore directly still sees only `permission-denied` from the rules.
- What was in the four failed weeks.

## 2026-12-23: A saved task reported as "You don't have permission to do that" (cause found)

### Why
- Radar's read-only audit found all four "failed" weekly tasks saved: 62 of 84 present, the 58 reported plus those 4. So the failures were reported after the write had succeeded.
- Nothing after the write can show that message:
  - `createTask` returns right after the commit;
  - the Add task dialog only sets screen state and closes;
  - a refused listener shows a banner or an empty list, never this message;
  - the in-app assistant can't create tasks.
- The cause is the write being sent twice:
  - When the connection drops after Firestore has applied a write but before the device hears back, the Firestore SDK sends the same write again.
  - `createTask` chooses the task and history ids on the device, so the resend lands on the documents the first attempt created.
  - The rules see an update that changes `createdAt` and refuse it, and the SDK rejects the commit with `permission-denied`.
  - The batch is all-or-nothing, so the task and its history were saved exactly once and nothing was duplicated.
  - A script that stops at the first error then skips the remaining weeks.
- Reproduced in the emulator by dropping the connection mid-commit: 81 of 150 `createTask` calls reported `permission-denied`, and every one of those tasks was saved. Long concurrent runs on a real network make lost acknowledgements more likely.

### Change
- `createTask` now chooses both ids before writing: the task's and its "created" history entry's.
- When the commit is refused, `createConfirmed()` reads both documents from the server (not the local cache).
  - It reports success only if the task matches the attempted payload field for field: creator (this account), organization, project, title, description, status, priority, assignee, assigned-by and dates.
  - The history entry must match too: same task, this account, type "created", same text.
- Both ids are random and unsent before the commit, and the rules only let an account create a task as itself. So matching documents can only be this attempt's own write.
- Anything else, including a failed read, leaves the original error.
- The read is one the rules already allow. No rules, schema or data change.

### Tests
- `tests/task-create.rules.test.js`:
  - an identical batch resent is refused although the task was saved, with no duplicate;
  - 60 creates with the connection dropped mid-commit: no saved task is reported as failed, every returned id is the saved task, there are no duplicates, and there is one history entry per task (this failed before the fix);
  - a real refusal is still reported as `permission-denied`;
  - the recovery check confirms only an exact match: not a different title, date, assignee, creator or project, a missing or mismatched history entry, or documents this account can't read.
- **How the connection-drop test works:**
  - The real SDK runs against the emulator, with nothing stubbed.
  - `disableNetwork()` at a random moment closes the SDK's connection while the commit is in flight, and `enableNetwork()` reconnects. The SDK then resends un-acknowledged writes by itself.
  - The fault is injected (a deliberate disconnect); the resend is the SDK's real behaviour.
  - The test counts the SDK's own reports of refused resends and fails if there were none. With recovery disabled, it fails.

### Not fixed here (same exposure)
- Other writes that create a document with a device-chosen id can also be reported as failed after being saved:
  - comments and chat messages;
  - the history entry written with every task update (claim, give back, edit, progress note, help).
- A general fix would confirm, the same way, that the batch's new history entry or comment exists.

## 2026-12-24: Consistent categories, a three-step expansion button and a sticky toolbar

### What changed
- **Categories.** Today, My tasks and Projects share one bar, Open · Waiting · Delegated · Done, and the task details use the same four words. The definitions live in `src/lib/categories.js`; My tasks' lists (`myTaskLists`) use them.
- **Expansion.** One button, leftmost in the toolbar, cycles Expand One Level → Expand All → Collapse All. Every visit starts fully collapsed.
- **Sticky toolbar.** The category bar and the tools row stick under the page bar on phones and at the top on desktop, and wrap on narrow screens.

### Decisions on the ambiguities
- **Delegated is not a status.** My tasks already defined it as "unfinished tasks I assigned to someone else" (`assignedBy` is me, the assignee is someone else). It stays that, on every screen. No status was added or renamed, and no task data changes.
- **Open includes Waiting in the lists.** My tasks' Open has always listed my unfinished tasks, Waiting ones included, so Open means "unfinished" everywhere. Projects' Open with Include done off is therefore exactly the earlier Projects list. In the task details, Open is pressed only for To do and In progress, because there the Waiting button is the more specific match.
- **Task details control.** Open, Waiting and Done write statuses through the existing Undo-able status change. Open on a Waiting or Done task writes To do; on a To do or In progress task it writes nothing, so In progress is never silently downgraded. Delegated writes nothing: for a project manager it focuses the existing Responsible picker (the assignment workflow, with its own history entry); for others it explains that only a project manager can delegate. It shows pressed alongside the status when I delegated the unfinished task.
- **In progress can no longer be chosen** from task details. Existing In progress tasks keep that status and badge, and it can still be stored by other paths (nothing in the rules changed). Choosing it from the details would need a fifth button, which the request ruled out.
- **Include done and Done.** On Done the checkbox shows ticked and fixed; on Waiting unticked and fixed. The person's own choice is kept and returns on Open and Delegated. So Done is never empty because the box was off, and the checkbox never contradicts the list.
- **Expansion state model.** A view now records the default for organizations (`orgsClosed`) plus exceptions. Fully collapsed means organizations are closed unless opened, so an organization whose tasks load later starts closed too. The label rule: everything open → Collapse All; every organization open or any project open → Expand All; otherwise Expand One Level.
- **Visits instead of saved views.** Today and My tasks used to keep their open rows in `localStorage`. Since every view must now start fully collapsed, they use the same in-memory visit as Projects and People: the navigation starts a new visit, Back from a task or project restores it, and data updates never reset it. Old `mh-today-*` / `mh-mytasks-*` keys are simply no longer read.
- **Sticky offsets.** The window is the scrolling container. The page bar publishes its measured height (`--page-bar-h`), because it can wrap; the toolbar publishes `--list-tools-h`, so table and Tight headings stick below it and `scroll-padding-top` keeps focused rows visible.

### Tests
- `tests/categories.test.js`: the four categories over synthetic tasks; My tasks' lists agree with the shared definitions; Include done states; Today's Done with the box off; the task details' pressed states and the statuses each tap may write (Delegated never writes one).
- `tests/ui-cleanup.test.js`: the three-step cycle, labels after manual triangle changes, late-arriving organizations, and the same steps during search.
- `tests/board.test.js`: per-screen, per-account visits for Today and My tasks.
- e2e: the cycle on Projects (and during search), the Done/Waiting checkbox states on My tasks and Projects, the new task details control including Delegated, and a new test that scrolls each screen at phone and desktop widths and checks the toolbar position, opacity, order and wrapping at 320px.

## 2026-12-24 (revised): To Do · Waiting · Delegated · Done, and a proposal for outside delegation

### The revised meanings
- **To Do**: not started. **Waiting**: started, but progress depends on something else (mail, an appointment). **Delegated**: someone outside Many Hands is doing it, a special case of waiting. **Done**: complete.
- The categories are distinct (`categoryOf()` puts every task in exactly one). Waiting and Delegated tasks are no longer listed under To Do.
- Assignment to a Many Hands member, or someone taking a task, is not delegation. The earlier "assigned by me to someone else" meaning of Delegated is gone everywhere, including My tasks.
- Include done now applies only to To Do. It is fixed off on Waiting and Delegated and fixed on for Done.
- The task details menu has no heading and no In progress option.

### In progress
- `doing` is still a valid stored status: the rules allow it and the assistant's set-status tool can still write it. Tasks with it are unfinished and not waiting, so they are listed under **To Do**, keep their "In progress" badge, and show To Do pressed in task details.
- Tapping To Do on one writes nothing. Only an explicit Waiting or Done changes it. Nothing is migrated.
- I could not count production In progress tasks: this session has no read access to production. The emulator seed has some.
- Open choices for later: leave them as they are; run a reviewed one-time change from In progress to To do (with a backup, only on approval); or stop the assistant offering In progress.

### Outside delegation needs a schema and rules change (proposal, not implemented)
- **What exists:** `validTask()` in `firestore.rules` allows only a fixed list of task fields (`hasOnly`) and the statuses `todo`, `doing`, `waiting`, `done`. There is nowhere to record an outside person, so the app can't store a delegation today.
- **For now:** the app reads `delegatedTo` (absent on every task, so Delegated lists are empty) and the Delegated button explains that the change is pending.
- **Minimal proposal:**
  - One optional task field, `delegatedTo`: null, or text of 1 to 80 characters (the outside person's or business's name, as typed). No contact details.
  - No new status. Delegated = status `waiting` + `delegatedTo`. Versions of the app without this change show such tasks as Waiting, which is still correct.
  - Rules:
    - add `delegatedTo` to `validTask()`'s allowed fields;
    - validate it: absent, null, or text of 1 to 80 characters, and non-null only when the status is `waiting` or `done`;
    - add it to `contentFields()` and to the assignee's allowed-change list, so exactly the people who can already change a task's status (project managers, the assignee, the creator of an unassigned task) can set or clear it.
    - Nothing else changes: assignee, identity, moves and reading are untouched.
  - App:
    - Delegated asks "Who is doing it?" and writes status Waiting + the name, with a history entry ("Delegated to … (outside Many Hands)") and Undo.
    - To Do or Waiting clears the name. Done keeps it as a record.
    - Task details show "Delegated to …".
    - `src/lib/taskInput.js` mirrors the new check.
  - The Many Hands assignee stays responsible for following up with the outside person.
  - **Privacy:** the name is visible to everyone in the organization, like the description.
  - **Release order:** deploy the rules first (existing tasks remain valid), then the app. Rules deploy manually (docs/deploying-rules.md).
  - **Tests:** rules tests for who may set and clear it, length, and status coupling; unit and UI tests for the menu.

## 2026-12-24 (round 3): outside delegation implemented, In progress removed

### Decisions
- Delegated is implemented with the optional `delegatedTo` field, as proposed above. The rules change is minimal: the field is allowed, validated (1–80 characters, not blank, only on `waiting` or `done`), and editable by exactly the people who can already change the status.
- The menu **To Do · Waiting · Delegated · Done** is used, with no heading, on Today, My tasks, Projects, the project page (replacing its To do / In progress / Waiting groups and Show done) and task details.
- In progress is gone as a choice everywhere, including the assistant's prompt and tool list. Legacy `doing` remains valid in the rules so old records stay editable, and is displayed as To Do with no badge, warning, review group or migration.

### How delegation works
- Delegated in task details opens "Who is doing it?" (maximum 80 characters; a hint says everyone in the organization can see the name).
- Saving writes status `waiting` + `delegatedTo` in one transaction with a `status` history entry: "Status: To Do → Delegated to Ace Plumbing (outside Many Hands)". Undo restores the previous status and name, under the same "nobody changed it since" check as before.
- The details show "Delegated to … (outside Many Hands). Sam is responsible for following up." The assignee is never changed by delegating.
- To Do and Waiting clear the name. Done keeps it ("Was delegated to …"). Giving a task back, or a manager unassigning it, clears it, because those return the task to To Do. Need help with Waiting also clears a name left on a Done task.
- Taking or assigning a task never sets `delegatedTo`.

### Deployment order
**Firestore rules before the app.** Under the old rules the new app can't save Delegated (refused, nothing written). Under the new rules an old cached app keeps working, except that it can't move a delegated task to To Do or give it back (refused, nothing written). Details and rollback: docs/deploying-rules.md, "Release: task categories and outside delegation". The assistant worker's tool list should be redeployed by its owner; the app refuses In progress either way.

### Tests
- Unit: categories (`patchForCategory`, labels, no In progress), status history wording, `delegatedTo` input checks, board labels for legacy In progress.
- Rules (`tests/delegation.rules.test.js`, emulator): who may delegate; length, blank and status coupling enforced even with the app bypassed; history and Undo; Waiting/To Do clear; Done keeps; claim and assign don't delegate; give back and unassign clear; reassigning keeps the delegation; legacy In progress editable; members read the name, outsiders can't read the task. `tests/status.rules.test.js`: the app refuses to write In progress.
- e2e: the delegation flow in task details (Cancel, Save, note, history, Undo bar, edit, Waiting clears, Done keeps); the Delegated list on My tasks; the project page menu with Include done keeping the Done label.


## 2026-12-25: approved app icon

- The approved icon (a yellow outline hand on dark green) is kept at full size in `docs/brand/many-hands-icon.png`, 1254×1254. Every app icon is made from it:
  - favicons: 32 and 48px;
  - Apple touch icon: 180px;
  - PWA icons: 192 and 512px, and the 512px maskable icon. The hand sits well inside the maskable safe zone (the central 80% circle).
- **Resizing:** I used Chrome's canvas, halving the size at each step.
- **Grain removal:** the source has fine grain in its flat colours. After resizing, pixels very close to the flat green (#015440) or the flat yellow (#F8CE70) are set to exactly that colour, and anti-aliased edges are kept. This took the 512px icon from 243 KB to 25 KB with no visible change.
- **In the app:** the sidebar and sign-in mark (`Logo` in `src/components/ui.jsx`) shows the same 192px image in its rounded square; it used to be a drawn SVG hand. `--logo-bg` is the icon's green, so the square looks the same while the image loads.
- **Unchanged:** `favicon.svg` (the old drawn hand) is removed. The browser theme colour (#1F5E4E) and the manifest colours are unchanged.
- **Installed copies:** home-screen icons on installed copies update when the operating system next refreshes the web app's manifest. That can take a while, or need a reinstall, depending on the platform.

## 2026-12-25 (later): All Tasks, Members, invitations in Messages, compose, calendar ownership

### What changed
- Navigation: **All Tasks** (was Projects) and **Members** (was People); the sidebar no longer repeats the account as a link with the user's name (Me stays). Projects themselves are unchanged.
- Invitations appear in **Messages** for the invited, verified address, with an unread badge, **Accept invitation** and **Decline**. Repeats fold into one; accepted, declined, revoked, expired or already-satisfied ones aren't shown. The inviter's confirmation now says the invitation will appear in the recipient's Messages; a link is optional, tucked under "Optional: copy a link to the app".
- Messages has a **+ New message** composer (members you share an organization with only; existing conversations are reused).
- Calendar: **Mine only | All**, mine highlighted, others gray, "Responsible: …" in the day's list.
- Today, My tasks and All Tasks: **Add task / Add project / Add organization** buttons after the filters (the three-dot menu on All Tasks is gone; Invite member is its own icon button), the column heading **Org > Proj > Tasks**, and a fully expanded start.
- "People"/"Person" became "Members"/"Member" where they mean app participants. Wording about an outside delegate is unchanged.

### Deployment order
Rules first (one new branch: the invitee may decline). See docs/deploying-rules.md, "Release: All Tasks, Members, invitations in Messages…". No indexes.

### Tests
- Unit (`tests/release-messages.test.js`): actionable invitations, repeats, already-a-member, badge label, composer recipients, calendar filter, headings, expansion, navigation labels.
- Rules (`tests/invitations-messages.rules.test.js`): discovery only by verified email; nobody else can query or read; new and existing users accept with the invited role; duplicates used up together; decline only by the invitee and only while pending; declined can't be accepted; composer reach limited to shared organizations.
- e2e (`tests/e2e/release-messages.spec.js` plus updated specs): the whole invitation flow in Messages (repeat, decline, unrelated account sees nothing), composing and thread reuse, calendar ownership, creation buttons and dialogs, 320px toolbar wrapping, sticky toolbar with the new buttons, initial expansion.

### Known limitations
- The invitee must confirm their email address (Firebase's verification email) before invitations can be read; that's the privacy boundary. No invitation email is sent.
- Members of an organization that only you belong to don't exist, so the composer shows its empty state until you share an organization with someone.


## 2026-12-26: Three roles, edit forms, uniform comments, confirmed deletes, contextual creation (ADR-018)

### What changed
- **Roles:** Owner, Administrator, Viewer. Owners and administrators create and edit everything in their organization without project membership; viewers read and comment. Owner-only powers (inviting administrators, changing roles, removing administrators, ownership) are unchanged. Project manager/contributor rows no longer grant anything. Stored `member` means Viewer; nobody was promoted.
- **Edit task / Edit project / Edit organization:** one form each, name once as a field, Save and Cancel at the bottom, nothing written before Save, return to where they were opened. Viewers see a read-only task with Comments. The project page lost its roster, Join/Leave and settings form; archive and move live under *Manage project*. The organization page's settings form moved to Edit organization.
- **Comments:** "Name: text", no avatars, the same style for everyone; posting is separate from Save.
- **Edit/Delete row actions** (pencil, trash) on tasks; pencil on projects and organizations. Every destructive action asks first (`ConfirmDialog`).
- **Contextual creation:** + Project on organization rows, + Task on project rows, + Organization at the top. The generic Add task / Add project buttons are gone. Empty parents stay listed for people who may create in them.
- **Assistant:** the same permission checks (`src/assistant/plan.js`, split out so it can be unit tested); viewers may only comment through it.

### Deletion behaviour (audited)
- Tasks: deleted only after confirmation, by owners/administrators; the task document only (comments and activity are left orphaned, as before).
- Comments: author, or an owner/administrator; confirmed.
- Projects and organizations: cannot be deleted (rules); projects are archived (now confirmed). Proposal for real deletes: a server-side job, not implemented.
- Members (remove), invitations (cancel), leaving an organization: confirmed; rules unchanged except the role names.

### Deployment order
Rules first (docs/deploying-rules.md, "Release: three roles…"), then merge. Optional `scripts/migrate-member-to-viewer.mjs` later, dry run by default; not run.

### Tests
- Unit: `tests/permissions.test.js` (rewritten), `tests/release-roles.test.js` (form save plan and validation, keep-empty board, assistant refusals, migration plan).
- Rules: `tests/roles.rules.test.js` (admins without project membership; viewers comment but can't create/edit/delete/assign/change state; legacy manager/contributor with Viewer role can't edit; cross-organization blocked; invitations and role changes), plus older rules tests updated for the new model.
- e2e: `tests/e2e/release-roles.spec.js` (three accounts, Edit task save/cancel/validation/delegation/return with filters, uniform comments with and without a photo, viewer read-only, delete cancel/failure/success, Edit project/organization, ⓘ by mouse/keyboard/touch, contextual creation, 320px, Tight display), plus older specs updated for the new buttons and forms.

### Known limitations
- ~~Tight display has no per-task pencil/trash~~ (resolved in the update below).
- Former project managers/contributors with the Member role lose editing until an owner makes them Administrator.
- Old cached apps show the `viewer` role without a label until reopened.

## 2026-12-26 (later): PR #16 final decisions: Tight display as the same tree, Personal list from Me, administrators promote viewers

### What changed
- **Tight display** now renders the same Org > Proj > Tasks tree as normal display on Today, My tasks and All Tasks: the same heading, three-step expansion button (starting at Collapse All), triangles, + Project / + Task and Edit/Delete. It is only more compact (`[data-display='tight']` styles). `FlatBoard` (the separate Org | Proj | Task table) was removed. Short labels show as a small tag beside names in Tight display.
- **Me → Create Personal list** for anyone without one, using the duplicate-safe `ensurePersonalTasks` (the old Me button made a randomly named "My list" each time). Once it exists: **Open Personal list**.
- **Administrators promote viewers**: Members → Make administrator (confirmed). New rules branch and `promoteToAdmin` service check; demotion stays owner-only. `ConfirmDialog` gained `danger={false}` for non-destructive confirmations.

### Deployment order
Unchanged: rules first (they include the new promotion branch), then merge.

### Tests
- Rules: administrators promote viewers and legacy members only; never demote, never the owner, never themselves, role only, no ownership transfer; viewers promote nobody; no cross-organization changes; Personal list private to its owner.
- Unit: `canPromoteToAdmin`.
- e2e: Tight display on all three screens at 320px/390px/desktop (heading, cycle, triangles, row actions not toggling, Edit/Delete with confirmation, expansion kept after a task), Personal list from Me (create once, then link, private), administrator promotes a viewer (cancel, confirm, live update), viewer sees no promotion control.

## 2026-12-26 (evening): Focused Today and My tasks, no Mark done in Tight display, + Member per organization

### What changed
- **Today and My tasks hide empty rows.** Only projects holding a task that matches the screen's filters, and only organizations holding such a project, in normal and Tight display. Both screens now share `focusedBoard`, `todayFor` and `myTasksFor`, so the tests exercise exactly what the screens show. The `keepEmpty` option from PR #16 (empty parents kept for their + Project / + Task) is gone; All Tasks keeps listing every organization and project. Today's date rules are unchanged. The tree is recalculated whenever tasks change (it used to recalculate only when the set of task ids/statuses changed).
- **Tight display: no Mark done** on Today and My tasks task rows. Edit and Delete stay.
- **Members: + Member beside each organization** where the person may invite, opening the invitation form for that organization (no picker) in a dialog. The global + is gone. Organizations where one may invite stay listed even with nobody else or no search match (the row's count reads "0 members"; "No other members." shows only when no organization is listed). Members uses the same tree in Tight display; the flat table and its CSS are removed.

### Deployment order
App only: no rules or index changes.

### Tests
- Unit (tests/focused-lists.test.js): hierarchy and empty-row hiding on both screens; assignment, date, category and Include done changes; Today's overdue/follow-up rules unchanged; expansion kept across recalculation; `peopleByOrg` keep; source checks for no Mark done in Tight and + Member wiring.
- e2e (tests/e2e/focused-lists.spec.js): both screens in normal and Tight display at desktop, 390px and 320px; changes through the edit form; Mark done only in normal display; Edit/Delete with confirmation; + Member targets the right organization (the invitation names it); viewers get no + Member.

- **My tasks is only what's assigned to me, in every category.** Waiting and Delegated no longer include follow-ups (tasks I created or assigned to someone else); those are on All Tasks. "Take it" no longer appears on My tasks, since unassigned tasks aren't listed there.
