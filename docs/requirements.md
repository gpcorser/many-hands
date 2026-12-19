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
| R3.1 | Home is "Today": overdue, due today, follow-ups, a short prioritized list, clear empty states | Done |
| R3.2 | "My tasks" (tabs Open · Waiting · Delegated · Done; Delegated = open tasks I assigned to someone else) and a prominent Add task button; title-only add when the project is known | Done |
| R3.3 | Person view: their tasks (in shared organizations), tasks I assigned them, tasks they assigned me, waiting, recent updates | Done |
| R3.3a | Person view names the organization it is shown in ("In Alano Club") and lists the **other** organizations both of us belong to as short labels (full name on hover and for screen readers). Never their personal workspace or organizations I'm not in; hidden when there are none | Done (unit tests; screenshots) |
| R3.4 | Calendar, messages and profile remain reachable; no fake appointments or external-calendar claims | Done |
| R3.5 | Readable text, 44px+ touch targets, labels, contrast, no horizontal scrolling at 320–390px | Done at 320/390/1280 in Chrome; real-device check outstanding |
| R3.6 | Floating controls don't cover content or focused fields | Manual (assistant button and tab bar hide while typing; pages pad the bottom) |
| R3.7 | Installable PWA and desktop layout preserved | Build checked; installation needs a real device |
| R3.8 | Projects is a dense board: every organization I belong to, grouped, one row per task (Org · Project · Task · Person · Status); empty projects listed; done tasks on request; search; sortable headings; per-person remembered expand/collapse; two-line rows on phones | Done (unit + UI tests at phone and desktop sizes; screenshots at 320/390/1280, light and dark) |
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
| R4.8 | Moving a project to another organization is an administrative tool, not a client permission: ids (project, tasks, comments, activity) and history kept; dry run listing every record and every visibility change; required decisions for members, assignees and invitations outside the destination; backup; one atomic transaction that aborts if anything changed since the dry run; validation and catch-up; field-level undo. Nobody is invited or given access automatically | Tool ready and emulator-tested (`scripts/move-project.mjs`); no live move run |

## R5. Future agents

Task data access goes only through `src/services/`. No AI providers were added and agents have no special privileges. The existing in-app assistant now uses the same services and only sees what the signed-in person can see.
