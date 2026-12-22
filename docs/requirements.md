# Requirements

Many Hands is a shared task system for people (and, later, AI agents). The overriding requirement is that it be **extremely simple to use on a phone** for collaborators with little technical experience.

Status: **Done** = implemented and covered by automated tests; **Manual** = implemented and checked by hand only; **Not done** = not implemented.

## R1. Organizations, projects, membership

| # | Requirement | Status |
| --- | --- | --- |
| R1.1 | A person can belong to several organizations and projects | Done |
| R1.2 | Roles: org owner, org administrator, project manager, contributor (plus plain org member) | Done |
| R1.3 | People see only the organizations they belong to, with every project, task, comment and activity entry in them; nothing from other organizations or anyone's personal workspace | Done (rules tests) |
| R1.4 | **Changed Dec 2026:** every organization member sees all of its projects and tasks without being on the project. This replaces the earlier project-private model, where org membership alone exposed nothing. Seeing grants no editing: working on tasks still needs a place on the project | Done (rules + UI tests) |
| R1.5 | Authorized members create projects | Done (any org member; they become its manager) |
| R1.6 | Everyone can create a private personal workspace that nobody else can join, including app admins and org owners | Done |
| R1.7 | Simple organization switcher, hidden when there is only one choice | Done |
| R1.8 | Invite an existing or new person to an org and, optionally, a project; bound to a verified email; expiring; single-use | Done |
| R1.9 | Invitations are emailed automatically | Not done (by design: no email service). The app creates the invitation and offers **Copy link**, and says plainly that nothing was sent |
| R1.10 | Optional organization **short label** (1–10 letters or digits, one word), set at creation and editable by owners and admins; shown in compact cells, with the full name in headings | Done (rules + unit + UI tests) |
| R1.11 | **New organization**, **New project** and (for owners/admins) **Invite people** are on Projects on phone and desktop, even for people who already belong to organizations | Done (UI tests) |

## R2. Tasks

| # | Requirement | Status |
| --- | --- | --- |
| R2.1 | Title (required), description, project, one responsible person or none, created by | Done |
| R2.2 | Status: To do, In progress, Waiting, Done, set only with the labeled Status selector (four buttons, current one pressed); arrow keys or scrolling can't change it | Done |
| R2.3 | Optional due date and follow-up date; priority High / Normal / Low | Done |
| R2.4 | Comments and a timestamped activity history | Done |
| R2.5 | Contributors create tasks and claim unassigned ones; assignees update their own | Done |
| R2.6 | Managers assign, reassign and manage, but only to eligible project members | Done |
| R2.7 | Post update and Need help never change the status. Need help can also set Waiting, but only when "Also set status to Waiting" is ticked. List rows have a labeled **Mark done** button (no checkmark-only control) | Done |
| R2.8 | Every status change is recorded with old and new status ("Status: To do → Done") and offers **Undo**. Undo goes through only if nobody has changed the task since; otherwise it says so and changes nothing | Done (unit, emulator and UI tests) |

## R3. Daily use on a phone

| # | Requirement | Status |
| --- | --- | --- |
| R3.1 | Home is "Today": only my overdue tasks, tasks due today and follow-ups due ("Nothing overdue or due today" when empty), grouped Organization → Project → Task like Projects. Each task appears once, with short badges for every reason that applies (Overdue · date, Due today, Follow-up). Only organizations and projects with such a task appear; organization and project rows show at first, tasks collapsed; Expand all / Collapse all; accurate counts. No greeting, no Add task, no planning lists | Done (unit tests for eligibility and grouping; UI test; screenshots) |
| R3.2 | "My tasks": tabs Open · Waiting · Delegated · Done (no "Show" label; Delegated = open tasks I assigned to someone else), each grouped Organization → Project → Task, empty groups hidden, organization and project rows at first with tasks collapsed, Expand all / Collapse all. A compact + Add task button; Mark done with Undo, Take it, and task details from the rows | Done (unit + UI tests) |
| R3.3 | Person view: their tasks (in shared organizations), tasks I assigned them, tasks they assigned me, waiting, recent updates | Done |
| R3.3a | Person view names the organization it is shown in ("In Alano Club") and lists the **other** organizations both of us belong to as short labels in the organization color. The full name shows on hover, for screen readers, and on touch (tap a label to show or hide it; 44px targets). Never their personal workspace or organizations I'm not in; hidden when there are none | Done (unit tests; screenshots at 320/390/1280) |
| R3.4 | Calendar, messages and profile remain reachable; no fake appointments or external-calendar claims | Done |
| R3.5 | Readable text, 44px+ touch targets, labels, contrast, no horizontal scrolling at 320–390px | Done at 320/390/1280 in Chrome; real-device check outstanding |
| R3.6 | Floating controls don't cover content or focused fields. The assistant button has a reserved slot: on phones the right end of every screen's sticky top bar; on desktop the top right of a gutter that page content keeps clear. The tab bar hides while typing | Done (browser check at 320/390/1280); real-phone keyboard check outstanding |
| R3.7 | Installable PWA and desktop layout preserved | Build checked; installation needs a real device |
| R3.8 | Projects is an Organization → Project → Task tree: a triangle button (aria-expanded) per organization and per project, names open details; empty projects listed; task rows show title, person, status and due date without ancestor names; desktop shows a compact table (Task · Person · Status · Due) whose headings sort tasks. Entering Projects from the navigation always shows organizations open with their project rows and tasks closed; during a visit the tree can be changed, and coming back from a project or task restores it and the scroll position | Done (unit tests for the model and visit memory; UI tests at phone and desktop sizes; screenshots) |
| R3.8a | Projects controls: one "Projects" title, a search icon, and **More** (New project, New organization, Invite member for owners/admins, Show/Hide archived projects). Visible above the tree: **Expand all**, **Collapse all** and an **Include done** checkbox (done tasks only; their projects stay listed). Archived projects are a separate choice with its own chip. No Sort by menu. Search opens the ancestors of matches; clearing it restores the visit's tree | Done (unit + UI tests) |
| R3.10 | Entity colors: organization names and short labels blue, project names orange, everything else green/mint; status, warning and destructive colors unchanged. Shared tokens (`--org-fg`, `--project-fg` with hover/background variants, light and dark, ≥5.3:1 contrast) and components (`OrgName`, `ProjectName`, `.ent-org`, `.ent-project`). Used on the board, group headings, project and organization pages, Today/My tasks rows, People, task breadcrumbs, settings, selectors (the chosen value, plus an adjacent "In …" line), invitation summaries. The Projects navigation item is not colored. The assistant shows no organization or project links, so it has nothing to color | Done (UI tests compare computed colors with the tokens; screenshots light and dark) |
| R3.11 | Project settings show the project's organization above its name: full name in blue (personal workspaces too), visibly read-only (dashed outline, not a field). Moving is a separate action (R3.18), never an edit of this field | Done (UI test; screenshots) |
| R3.12 | Compact screens: each screen's title appears once in a sticky top bar (the tab bar names root screens); detail screens have a back button and a short context line instead of repeating the name; no large greetings; tighter spacing and buttons, unchanged body text size, 44px targets, visible focus, no sideways scrolling, titles wrap instead of breaking words with large text | Done (UI test: one h1 and no repeated headings per screen; before/after screenshots and a 150% reflow check at 320/390/1280) |
| R3.13 | Optional help: small "i" buttons replace long explanations. They open on tap, click, Enter or Space, close on a second tap, Close or Escape, have descriptive names, and their text is always the button's accessible description. Errors, validation, warnings, confirmations and permission messages are never hidden inside them | Done (UI test with touch and keyboard) |
| R3.14 | Wording: the interface never uses singular they/them/their for one person; it uses the name, "member", "user" or "recipient", or rephrases. Private messages and user content are not changed | Done (text audit) |
| R3.15 | Remembered views: Today and My tasks each keep their own open/closed state per account on the device; Projects and People keep theirs for the current visit only. No screen ever reads another account's state | Done (unit tests) |
| R3.16 | People is grouped by organization (blue headings, member rows "Name · Role", lists open at first, a triangle per organization). Someone in several of my organizations is listed under each. Only shared organizations I belong to appear; Personal workspaces never do. Search filters within groups and hides empty ones. Opening a member keeps the organization (`?org=`), so "In …", "Also in", messaging and contact actions work as before | Done (unit + UI tests) |
| R3.17 | Global Add task (My tasks) starts every time in my own private Personal workspace and its default project "Personal tasks", identified by kind, owner and reserved id (never by name). Both are created on first save if missing, without duplicates even from two devices at once. Organization and Project are shown before saving; another organization where I hold a place on an active project can be chosen, then a project in it; changing the organization clears an incompatible project and several projects need an explicit choice. Nothing falls back to a shared organization. Add task inside a project keeps that project and shows its organization and name read-only | Done (unit, emulator and UI tests) |
| R3.18 | **Move to organization** (Project settings) moves a whole project: the project, its memberships, tasks, comments and history, keeping ids, dates and links. Offered only to an owner/admin of both organizations (Personal: its owner), never into another account's Personal workspace, never for the default "Personal tasks" project. A preview shows source → destination, counts, who gains and loses access, project members and assignees outside the destination, and invitations to be cancelled; each kind of person outside needs an explicit tick (removed from the project / tasks unassigned). No one is invited automatically. Progress is shown; an interrupted move shows "still moving" with **Finish moving** | Done (unit, emulator and UI tests; ADR-014) |
| R3.9 | Messages badge: number of conversations with **unread** incoming messages (or marked unread), hidden at 0, capped at 99+, with an accessible name ("Messages, 2 unread conversations"). Opening a conversation reads what it shows; no reply needed. **Mark read / Mark unread** in the list, **Mark unread** in a conversation. Read state is private per person and synced across devices. A message arriving while older ones are marked read stays unread. Read-only (historical) conversations can be read and marked too. Replaces "awaiting your reply" | Done (unit, emulator and two-browser UI tests) |

## R4. Security and migration

| # | Requirement | Status |
| --- | --- | --- |
| R4.1 | Enforced in Firestore rules (reads, queries, comments, activity, profiles, invites, membership, reassignment) | Done |
| R4.2 | No moving records across boundaries except a whole-project move by an owner/admin of both organizations, where each record may only follow its project (`orgId` only, to the project's current organization, by an admin there); no role self-escalation | Done (emulator tests) |
| R4.3 | Legacy records invisible to new accounts until migrated | Done |
| R4.4 | Repeatable migration with dry run, backup, chosen org and owner, id preservation, validation, rollback | Done (emulator); never run against production |
| R4.5 | No private data left on a shared device after logout or an account switch | Done |
| R4.6 | Private messages only between people who currently share an organization; existing conversations preserved | Done |
| R4.7 | Release tolerates either deploy order, failed deploys and old cached PWAs without data loss or exposure | Done (emulator); see `migration.md` |
| R4.8 | A Personal workspace only ever has its owner: no invitations, no accepted invitations (even forged ones), no project members other than the owner, no administrator exception. Enforced in the rules from the reserved id, without extra document reads. An ordinary organization named "Personal" is unaffected | Done (emulator tests) |
| R4.9 | A project move is consistent and recoverable: a second move can't start before the first finishes; records written in the source during a move are carried along; pending invitations are cancelled in the same transaction that moves the project and never grant destination access; a move refused half way leaves every record readable where it was and can be finished later; history is never deleted; a project with hundreds of tasks and comments moves in batches. At every intermediate state (stopped before each batch and before the marker is cleared):
  - each record is readable exactly by members of the organization it is in at that moment;
  - records not yet moved can't be changed by anyone (roles, tasks, comments, deletions);
  - new tasks go only to the destination;
  - only an owner/admin of both organizations can continue or finish the move (not a source-only or destination-only admin, a member of both, or an admin removed half way) | Done (emulator tests, including tests that undo each of these rules and check they fail) |

## R5. Future agents

Task data access goes only through `src/services/`. No AI providers were added and agents have no special privileges. The existing in-app assistant now uses the same services and only sees what the signed-in person can see.
