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
| R3.1 | Home is "Today": only my overdue tasks, tasks due today and follow-ups due ("Nothing overdue or due today" when empty). No Add task, no "Next up", no "Needs someone", no planning controls; tasks are added from My tasks or a project | Done (unit + UI tests; screenshots) |
| R3.2 | "My tasks" (tabs Open · Waiting · Delegated · Done; Delegated = open tasks I assigned to someone else) and a prominent Add task button; title-only add when the project is known | Done |
| R3.3 | Person view: their tasks (in shared organizations), tasks I assigned them, tasks they assigned me, waiting, recent updates | Done |
| R3.3a | Person view names the organization it is shown in ("In Alano Club") and lists the **other** organizations both of us belong to as short labels in the organization color. The full name shows on hover, for screen readers, and on touch (tap a label to show or hide it; 44px targets). Never their personal workspace or organizations I'm not in; hidden when there are none | Done (unit tests; screenshots at 320/390/1280) |
| R3.4 | Calendar, messages and profile remain reachable; no fake appointments or external-calendar claims | Done |
| R3.5 | Readable text, 44px+ touch targets, labels, contrast, no horizontal scrolling at 320–390px | Done at 320/390/1280 in Chrome; real-device check outstanding |
| R3.6 | Floating controls don't cover content or focused fields. The assistant button has a reserved slot: on phones the right end of the sticky top bar (the Projects bar keeps the same room free); on desktop the top right of a gutter that page content keeps clear. The tab bar hides while typing | Done (browser check at 320/390/1024: only the bar or the empty gutter is under the button, at the top and scrolled, and while typing); real-phone keyboard check outstanding |
| R3.7 | Installable PWA and desktop layout preserved | Build checked; installation needs a real device |
| R3.8 | Projects is a dense board: every organization I belong to, grouped, one row per task (Org · Project · Task · Person · Status); empty projects listed; done tasks on request; search; sortable headings; per-person remembered expand/collapse; two-line rows on phones (long names end in "…") | Done (unit + UI tests at phone and desktop sizes; screenshots at 320/390/1280, light and dark) |
| R3.8a | Compact Projects header: one "Projects" heading in a single bar with a search icon (reveals the search field), **View** (Include done tasks and archived projects, Expand all, Collapse all, and sorting on phones) and **More** (New project, New organization, Invite people for owners/admins). Menus open with Enter/tap, close with Escape/tap outside and return focus. A chip shows when done/archived are included (and when a phone sort is active), and turns it off. The board starts right under the bar. Text size unchanged; targets 44px | Done (UI tests incl. keyboard; before/after screenshots: first group from 576–629px down to 64px; 0–2 of 9 rows visible before, 5–8 after) |
| R3.10 | Entity colors: organization names and short labels blue, project names orange, everything else green/mint; status, warning and destructive colors unchanged. Shared tokens (`--org-fg`, `--project-fg` with hover/background variants, light and dark, ≥5.3:1 contrast) and components (`OrgName`, `ProjectName`, `.ent-org`, `.ent-project`). Used on the board, group headings, project and organization pages, Today/My tasks rows, People, task breadcrumbs, settings, selectors (the chosen value, plus an adjacent "In …" line), invitation summaries. The Projects navigation item is not colored. The assistant shows no organization or project links, so it has nothing to color | Done (UI tests compare computed colors with the tokens; screenshots light and dark) |
| R3.11 | Project settings show the project's organization above its name: full name in blue (personal workspaces too), visibly read-only (dashed outline, not a field), with no way to move the project | Done (UI test; screenshots) |
| R3.9 | Messages badge: number of conversations with **unread** incoming messages (or marked unread), hidden at 0, capped at 99+, with an accessible name ("Messages, 2 unread conversations"). Opening a conversation reads what it shows; no reply needed. **Mark read / Mark unread** in the list, **Mark unread** in a conversation. Read state is private per person and synced across devices. A message arriving while older ones are marked read stays unread. Read-only (historical) conversations can be read and marked too. Replaces "awaiting your reply" | Done (unit, emulator and two-browser UI tests) |

## R4. Security and migration

| # | Requirement | Status |
| --- | --- | --- |
| R4.1 | Enforced in Firestore rules (reads, queries, comments, activity, profiles, invites, membership, reassignment) | Done |
| R4.2 | No moving records across boundaries; no role self-escalation | Done |
| R4.3 | Legacy records invisible to new accounts until migrated | Done |
| R4.4 | Repeatable migration with dry run, backup, chosen org and owner, id preservation, validation, rollback | Done (emulator); never run against production |
| R4.5 | No private data left on a shared device after logout or an account switch | Done |
| R4.6 | Private messages only between people who currently share an organization; existing conversations preserved | Done |
| R4.7 | Release tolerates either deploy order, failed deploys and old cached PWAs without data loss or exposure | Done (emulator); see `migration.md` |

## R5. Future agents

Task data access goes only through `src/services/`. No AI providers were added and agents have no special privileges. The existing in-app assistant now uses the same services and only sees what the signed-in person can see.
