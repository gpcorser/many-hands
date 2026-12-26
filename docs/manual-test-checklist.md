# Manual test checklist

Run these on real devices. The automated tests cover rules, migration and the main flows in desktop Chrome with phone emulation. They do not cover real touch screens, on-screen keyboards, installation, or iOS Safari.

Acceptance accounts: **A = `gcorser@gmail.com`** (organization owner) and **B = `gpcorser@svsu.edu`** (organization admin). On the live app, use their real passwords; `password123` exists only in the emulator. For the restriction checks below, also use a third, ordinary account (in the emulator: `sam@example.com`, plus `olive@example.com` as an outsider). The emulator preview starts with this setup already in place (`docs/local-preview.md`). On the live app, the setup steps under "Clean initialization" in `docs/migration.md` create it.

## Two-account phone check

Use phone A (account A) and phone B (account B), or one phone plus a private window.

1. **A:** Projects → New organization "Test Club" → New project "Spring clean-up".
2. **A:** Add task. Type only "Buy trash bags". It appears under *Needs someone*.
3. **A:** People → **+** (Invite member) → invite B's email to "Spring clean-up" as Contributor. The confirmation says **nothing has been sent**. Tap **Copy link** and send it to B yourself.
4. **B:** Sign up with that email. Today shows "You aren't in any projects yet". **Signing up granted nothing.**
5. **B:** Me → Invitations shows "Confirm your email first". Open the Firebase email, tap the link, return, and tap **I've confirmed it**. Then **Accept and join**.
6. **B:** The project opens. Tap **Take it** on "Buy trash bags". The row shows a ✓ button.
7. **B:** Open the task → **Need help** → "Need a ride" → *Ask for help*. Status shows **Waiting**.
8. **A:** Refresh the project. The task shows *Waiting*, and its history says "B asked for help: Need a ride". Nothing was sent to A's phone (expected: no notifications).
9. **B:** Open the task → **Done**.
10. **A:** People → B shows the task under recently updated. Me → Start my private list → add "Dentist". Also create a second project "Newsletter" in Test Club with one task, without adding B.
11. **B:** Projects shows **both** Test Club projects, including "Newsletter" (organization-wide visibility). Open "Newsletter": it says **You: Can view**, has no Add task, and its task has no "I'll do it" or comment box.
12. **B:** Confirm that B can't see "Dentist" anywhere (Today, My tasks, Projects, A's person view).
13. **A:** Org (Projects → Details) → remove B. **B:** Refresh. Test Club and all of its projects and tasks are gone.
14. **B:** Me → Log out. **A** (on B's phone): log in. None of B's data appears.

## Phone layout (each screen: Today, My tasks, Projects, a project, a task, People, a person, Org, Me, Calendar, Messages)

- [ ] No sideways scrolling at the phone's normal text size and at the largest text size.
- [ ] Every button is easy to hit with a thumb. Nothing sits closer than about a finger-width.
- [ ] While typing in any field, the on-screen keyboard doesn't hide the field, and the tab bar steps aside.
- [ ] The assistant button (when enabled) sits at the right end of the top bar on every screen. While scrolling, and with the keyboard open, it never covers a row, a Mark done / Take it button, the status buttons or the tab bar.
- [ ] The last item on each screen can be scrolled above the tab bar.
- [ ] Dark mode (Me → Dark mode): text is readable on every screen.
- [ ] VoiceOver (iOS) or TalkBack (Android): the tab names, "Add task", "Mark … done" and "Take it" are announced clearly.

## Projects tree (phone first)

- [ ] Tap **Projects** in the navigation: organization rows only (blue), fully collapsed, and the button says **Expand One Level**. This happens every time, even after Expand All on the last visit.
- [ ] A project's ▸ shows its tasks; an organization's ▾ hides its projects. Names open details pages. Counts match.
- [ ] Open a task, then ‹ Back: the same rows are open and the list is at the same scroll position. Same from a project page's ‹ back arrow.
- [ ] Tap Projects in the navigation while already on Projects: back to the starting view.
- [ ] The toolbar reads, left to right: the expansion button, **Include done**, **Include archived** (no menu), under the To Do · Waiting · Delegated · Done bar. Include done shows finished tasks; their projects never disappear when it's off.
- [ ] **Include archived** shows archived projects (with "· archived"); Include done does not show them, and either works without the other.
- [ ] There is no Sort by control. On desktop, the Task / Person / Status / Due headings still sort the tasks inside each project.
- [ ] **Search**: matches open their organization and project; clearing the search restores what was open.
- [ ] Task rows show title, then person · status · due date, never the organization or project name. Empty projects say "No active tasks".
- [ ] Org → **Organization name and short label**: "AL NO" or 11 characters is refused with a message; "ALNO" saves.
- [ ] Dark mode and keyboard: blue/orange names readable; Tab reaches triangles, names and headings; Enter/Space toggles.

## Today and My tasks trees

- [ ] Today groups overdue, due-today and follow-up tasks by organization → project. Each task appears once, with every badge that applies (e.g. "Overdue · Dec 18" and "Follow-up"). Only groups with such a task appear. Tasks start collapsed; Expand all shows them. "Nothing overdue or due today." when empty; no Add task.
- [ ] My tasks: each tab (To Do · Waiting · Delegated · Done) grouped the same way, empty groups hidden, Expand all / Collapse all. Mark done → Undo works from a row; Take it on unassigned tasks; tapping a task opens it.
- [ ] Today and My tasks each remember their own open/closed rows after closing the app; a second account on the same device starts fresh.
- [ ] **My tasks → +**: Organization shows **Personal (only you)** and Project **Personal tasks** (marked "(new)" the very first time). Save: the task appears under Personal → Personal tasks. Open + again: Personal again.
- [ ] In the same form choose a shared organization with several projects: Project says "Choose a project", Add task is disabled until one is picked. With exactly one project it is picked for you.
- [ ] Add task from inside a project shows that organization and project, read-only.
- [ ] Two phones signed in to a brand-new account both add their first task at about the same time: Personal → Personal tasks exists once.

## People by organization

- [ ] People lists each of your organizations as a blue heading with its members ("Name · Role") open beneath; a triangle closes a list. Someone in two of your organizations appears under both.
- [ ] Your Personal workspace never appears; neither does any organization you aren't in.
- [ ] Search filters members inside each organization and hides organizations with no match.
- [ ] Opening a member from an organization shows "In <that organization>", "Also in" labels, Message and contact actions as before.

## Move a project to another organization

Use two organizations you own or administer, on the emulator or test accounts only. Never move a real project while testing.

- [ ] Open a project you only manage, in an organization where you're a plain member: Project settings has no **Move to organization**.
- [ ] As owner/admin of both: **Move to organization** lists only organizations you own or administer, plus **Personal (only you)** (with "(new)" if you've never used it). It never lists another member's Personal workspace, and never appears for "Personal tasks".
- [ ] Choose a destination: the preview shows the project (orange), source → destination (blue), task/comment/history/membership counts, **Gains access** and **Loses access**, and any cancelled invitations.
- [ ] With a project member or assignee who isn't in the destination: a tick box for each kind appears and **Move to …** stays disabled until both are ticked.
- [ ] Move: "Moving… n of m", then "Moved to …". The page stays on the same project, now under the destination. Tasks, comments, history, due dates and links are unchanged. Someone only in the source no longer sees it; someone in the destination now does.
- [ ] Move into Personal: the preview says only you will see it; afterwards the project shows "Personal · only you".
- [ ] While a move is stopped half way (airplane mode, below): a source-only member can't edit, comment on or delete the project's tasks; a destination member on the project can add tasks; a destination owner who isn't in the source sees no **Finish moving** button.
- [ ] Turn on airplane mode right after tapping Move, then reopen online: the project page says "This project is still moving from …"; **Finish moving** completes it.
- [ ] Phone at 320 px, dark mode, 150% text: no sideways scrolling, tick boxes and button reachable above the navigation, nothing hidden by the assistant button.

## Compact screens and help buttons

- [ ] Every screen shows its title once, in the top bar; no "Hi, …" greeting. Detail screens (project, organization, person, conversation, invitations) have a ‹ back button and don't repeat the name below.
- [ ] Today: a short date beside the title, a calendar icon, and only overdue / due today / follow-ups. Rows in "Due today" don't also say "Due Today".
- [ ] My tasks: the count beside the title, a small Add task button, tabs To Do · Waiting · Delegated · Done with no "Show" label. Mark done and Undo still work.
- [ ] Me: small avatar, name, Edit, email and phone rows; one row per organization (blue name, role, ›); invitations, calendar, theme and Log out still there.
- [ ] Organization page: name once (blue), "You: role", a compact switcher; member rows "Name · Role"; **Invite member** opens the form; "Pending invitations" shows a count.
- [ ] Small **ⓘ** buttons (short label, new organization/project, members, invitations, messages, calendar, logging out, archiving): a tap opens the explanation, a second tap, Close or Escape closes it. Works with no mouse. Errors, warnings and confirmations are never inside one.
- [ ] Phone text size set to the largest (iOS Larger Text / Android Font size) and browser zoom 150–200%: titles wrap instead of breaking mid-word, actions move to a second line, no sideways scrolling.
- [ ] The UI never says "they/them/their" about one person ("Member email", "Project (optional)", "the recipient").

## Today and colors

- [ ] Today shows only overdue, due today and follow-ups due, or "Nothing overdue or due today". No Add task, Next up or Needs someone. My tasks still has Add task and the Delegated tab.
- [ ] Organization names and short labels are blue, project names orange, on: the board, a project page (title and organization line), the organization page, Today and My tasks rows, a person page, a task's "In <project>" line, the Add task project picker (with its "In <organization>" line), invitations. The Projects tab in the navigation is not orange.
- [ ] Status badges, warnings and Remove buttons keep their own colors.
- [ ] Project → **Project settings**: "Organization" above the name, the full name in blue (also "Personal" workspaces), dashed outline, not editable, no move option.

## Messages

- [ ] A and B (who share an organization) can message each other from People → person → Message.
- [ ] **Unread:** B sends A a message. On A's phone *and* desktop, Messages shows **1** (a screen reader says "Messages, 1 unread conversation"); the row has a dot and bold text. B's own badge stays empty.
- [ ] A opens the conversation on the phone: the badge disappears on the phone **and** the desktop, without replying.
- [ ] In the conversation, A taps **Mark unread**: back to the list, badge 1. Reload, sign out and in, or check the other device: still 1. **Mark read** in the list clears it.
- [ ] A sits in the open conversation while B sends another message: it appears and stays read. A goes to Today, B sends again: badge 1.
- [ ] Several messages from B count once. A second person's message makes it 2. (99+ above 99 is unit-tested.)
- [ ] There is no "Awaiting your reply" text anywhere.
- [ ] After B is removed from the organization, B still sees the old messages, gets "no longer share an organization" and no Send box, and can still open, Mark unread and Mark read that conversation.

## Task status

- [ ] A task panel shows the menu **To Do · Waiting · Delegated · Done** with no heading above it and no In progress option; exactly one button is pressed. A legacy In progress task (emulator only) shows To Do pressed and no "In progress" badge or warning; tapping To Do changes nothing.
- [ ] Tap **Waiting**: the bar says "To do → Waiting" with **Undo**; the history shows "Status: To do → Waiting". Undo puts it back and records that too. Tapping **To Do** on a Waiting or Done task sets To do.
- [ ] Tap **Delegated**: "Who is doing it?" opens and nothing changes until Save. Save a name: Delegated is pressed (not Waiting), the details say "Delegated to … (outside Many Hands)" and who is responsible for following up, the history shows "Status: To Do → Delegated to … (outside Many Hands)", and Undo restores To Do. The task is listed under Delegated, not To Do or Waiting, on My tasks, Projects and the project page.
- [ ] Tap Delegated again to change the name. Tap Waiting: the name is cleared and the history says so. Tap Done on a delegated task: it says "Was delegated to …". Give the task back: the name is cleared.
- [ ] Assigning the task to a member, or taking it, leaves Delegated unpressed and the task out of every Delegated list.
- [ ] Ask the assistant to set a task to In progress: it says it can set To Do, Waiting or Done.
- [ ] A sets Done; B then changes the same task (any field); A's Undo says "Not undone: the task changed after your update." and changes nothing.
- [ ] **Post update** on a To do task keeps it To do. **Need help** keeps the status; ticking "Also set status to Waiting" sets Waiting.
- [ ] In My tasks, **Mark done** on a row: the floating bar offers Undo, above the navigation, not covering it.
- [ ] Phone at 320px: the four status buttons are two rows, no word broken.

## People

- [ ] From People (organization X), open someone who is also in Y and Z with you: the page says "In X" and "Also in" with Y and Z's short labels in blue. Tapping a label shows its full name; tapping again hides it (on desktop, hover too).
- [ ] Someone only in X with you: no "Also in" row. Your personal list never appears.

## Include done, dates, navigation and Tight display (phone first)

- [ ] Today, My tasks and Projects: **Include done** is off when you arrive and adds finished tasks to To Do. It is greyed out on Waiting and Delegated (unticked) and Done (ticked); **Done** lists finished tasks even when you had left the box off, and going back to To Do brings your own choice back. Waiting tasks never appear under To Do.
- [ ] Edit a task: **Clear** next to Due date and Follow up on empties the field. Save, close and reopen: still empty. The task leaves Today and Calendar, and its status is unchanged.
- [ ] Open a task and Edit profile: the bottom tabs are still there and work. Change a field, then tap a tab: "Discard your unsaved changes?" appears. **Cancel** keeps the text.
- [ ] Calendar: ‹ Back returns to the screen you came from. Opened from a saved link, it goes to Today. The tabs stay visible.
- [ ] Projects → search icon: the title reads "Projects › Search". Include done and Include archived sit above the field, and the result count (or "No results") sits right under it. Include archived works with Include done off. Closing search brings back the same open/closed rows.
- [ ] ~~People → **+** opens Invite member.~~ (superseded: **+ Member** beside each organization) An ordinary member sees a short "only owners and administrators" note instead. Expand all / Collapse all work.
- [ ] Me: New organization, New project and Invite members each open their form right there.
- [ ] (Superseded for task screens by ADR-018's update: Tight display keeps the tree.) Me → **Tight display**: People becomes one-line rows. Tapping a row opens it. Dark mode is unaffected. Log out and in: still on for this account, off for another account on the same phone.
- [ ] With Tight display at the largest text size: no sideways scrolling, and task names are readable.
- [ ] Phone font size at its largest (Settings → Display → Font size and style): on Today and My tasks, **Mark done** is fully visible (below the task name if needed) and easy to tap. The To Do/Waiting/Delegated/Done choices wrap instead of overlapping.

## Project short labels and profile photos

- [ ] New project: Short label is optional. "two words" or "fair-2" shows an error, and Create stays possible after you clear it.
- [ ] Project settings: set the label to FAIR and Save. "Saved." appears and the panel stays open. Tight display shows FAIR in Proj. Searching "fair" finds the project. Clear the label and Save: the full name is back.
- [ ] As a contributor (not a manager), Project settings isn't offered.
- [ ] Edit profile → Choose photo: pick a large phone photo. A square preview appears. Cancel discards it. Choose it again → Save photo → "Photo saved." (takes a second or two at most).
- [ ] The photo shows in the sidebar or Me, and for another member of the same organization on People. Someone in no shared organization never sees it.
- [ ] Remove photo → Keep it does nothing. Remove → Remove brings initials back everywhere.
- [ ] Owner removes a member from the organization: that member no longer sees anyone's photo from there, and nobody there sees theirs.
- [ ] Pick a PDF or other non-image: "Choose a JPEG, PNG, WebP or GIF image." Pick a HEIC photo on Samsung: it is used, or you see "This phone couldn’t open that image…"

## One expansion button, toolbar, Tight alignment, People without me

- [ ] Today, My tasks and Projects, normal display: the button says **Expand One Level** on entry (organization rows only). Tap: projects show, it says **Expand All**. Tap: every task shows, it says **Collapse All**. Tap: back to organization rows and **Expand One Level**. Close one project by its triangle: **Expand All**. Open one organization by hand from fully collapsed (with others still closed): still **Expand One Level**.
- [ ] Scroll a long list on each of the three screens, phone and desktop: the category bar, the button and Include done stay visible under the page bar (phone) or at the top (desktop); the list scrolls under them and nothing is hidden behind them at the top. On a 320px phone the toolbar wraps (Include archived on its own line) with no sideways scrolling.
- [ ] With nothing to open (an empty list, or Include done off and nothing due), no button.
- [ ] Projects › Search: the toolbar (button, Include done, Include archived) stays above the field; "N organizations · … match" right under the field. Collapse all during a search, then clear the search: the tree is as you left it before searching.
- [ ] Tight display on Today, My tasks, Projects and People: each heading starts exactly above its column at 320px, 390px and desktop, in light and dark. Sorting on Projects adds ▲/▼ after the heading without moving it. Organizations stay blue, projects orange.
- [ ] People: your own name isn't listed in any group, in either display. Counts are of the others. An organization where you're the only member doesn't appear. With nobody else anywhere: "No other members." and the **+** still opens Invite member.
- [ ] People: **Collapse** while every group is open; close any group (button or triangle) and it says **Expand**.
- [ ] Log out and log in as another member on the same device: People now hides that account and shows the previous one.
- [ ] Unchanged: you can still assign yourself tasks, you appear in project member lists and organization settings, and your profile opens from Me.

## All Tasks, Members, invitations in Messages (December 2026)

- [ ] Navigation (phone bottom bar and desktop sidebar): **All Tasks** and **Members**; no "Projects" or "People" tab. The sidebar has **Me** and no second link with your name.
- [ ] Invite a synthetic address from Members or All Tasks: the confirmation says it will appear in their Messages when they sign in with that address. No "send this link" instruction.
- [ ] Sign up with that address, confirm it, open Messages (tap "I've confirmed it" if needed): an **Invitation** card, a badge on Messages, **Accept invitation** joins with the invited role. Invite twice: one card. Decline: gone, with a "Declined" note. An existing member invited to another organization sees it the same way. Another account never sees it.
- [ ] Messages **+**: choose a member, write, Send: "Message sent to …" and the conversation is listed once. Send again to the same person: still one conversation. With nobody shared: "There's nobody to message yet."
- [ ] Calendar: **Mine only | All**; mine bold with a solid edge and "Yours", others gray and dashed, "Responsible: …" in the day list; the filter survives changing month.
- [ ] Today, My tasks, All Tasks: start fully expanded, button says **Collapse All**; then Expand One Level, Expand All. Heading **Org > Proj > Tasks** whether expanded or collapsed. Buttons **Task** (green), **Project** (orange), **Organization** (blue) after the filters; each opens a dialog and creates nothing until submitted. At 320px they wrap with no sideways scrolling; the toolbar stays sticky.

## Roles, edit forms, comments, deletes (ADR-018)

Use three synthetic accounts on the emulators: an owner, an administrator and a viewer in one organization.
- [ ] Owner invites one address as **Administrator** and one as **Viewer** (an administrator's invite form has no role choice: Viewer only). Members shows the roles; there is no "Member" role.
- [ ] Administrator, on no project: **+ Task** on a project row creates a task; the dialog says "In Org › Project" and asks for no project. **+ Project** on an organization row: "In Org", no organization picker.
- [ ] Open a task as administrator: heading **Edit task**, title once as a field, no Back, no badge, no "Edit details". Empty title → "Enter a title." Delegated without a name → "Enter who is doing it." Save returns to the same list with the same filters, expansion and scroll; Cancel discards.
- [ ] Comments: "Name: text", the same look for everyone (also the owner with a photo), your own shown by your name. Post comment doesn't save the form, and Cancel doesn't drop a posted comment.
- [ ] Viewer: no + Project, + Task, Edit or Delete anywhere; a task opens read-only with Comments, and commenting works. No Save button.
- [ ] Delete task (row trash or the form's "Delete task"): a dialog naming the task and organization; Cancel keeps it; offline → the error shows and the dialog stays; Delete removes it.
- [ ] Archive project, remove member, cancel invitation, leave organization: each asks first.
- [ ] Edit project / Edit organization (pencil on the row or page): Save and Cancel return to where you were.
- [ ] ⓘ buttons open on tap/click/Enter and close on ✕ or Escape.
- [ ] At 320px and in Tight display: + Project / + Task stay on their parent rows; no sideways scrolling; Save/Cancel easy to tap.
- [ ] Tight display on Today, My tasks and All Tasks: the same tree as normal display (Org > Proj > Tasks, triangles, the button starting at Collapse All, pencil/trash on tasks), just more compact. Opening a task and coming back keeps what was open.
- [ ] Me with no Personal list: **Create Personal list** opens it; back on Me it says **Open Personal list**. Another account can't open its address.
- [ ] Today and My tasks list only organizations and projects that hold a matching task (normal and Tight display); a project with no matching task, or an organization with none, doesn't appear. Changing a task's date, category, responsible member or Include done updates the rows. All Tasks still lists everything.
- [ ] Tight display: no Mark done on task rows; pencil and trash remain (trash asks first). Normal display: Mark done is there.
- [ ] Members: no + at the top; **+ Member** beside each organization you own or administer opens the invitation for that organization (no picker) and doesn't fold the row. Viewers see no + Member. At 320px it fits.
- [ ] As an administrator: Members → **Make administrator** on a viewer (asks first). Not shown for administrators or the owner; no role picker. As a viewer: no promotion control.

## After the production release

- [ ] (Organization-wide visibility release) Rules were deployed **before** merging (`docs/deploying-rules.md`). Nobody saw "Many Hands is being updated".

- [ ] An installed copy that was opened before the release: if it shows "Loading…", close and reopen it, and it comes back as the new version.
- [ ] Opened again a day later, it starts the new version directly.

## Install and offline

- [ ] Android Chrome: the install prompt appears, the app opens from the home screen, and the icon looks right.
- [ ] iOS Safari: Share → Add to Home Screen, and it opens full screen.
- [ ] With the network off, previously seen screens still show, the offline banner appears, and changes fail with "You're offline…" instead of spinning.
- [ ] After logging out with the network off and back on, the next account sees nothing from the previous one.

## Desktop

- [ ] The sidebar lists Today, My tasks, Projects, People, Calendar, Messages and Me (and Admin for app admins).
- [ ] A task opens as a side panel over the page, and **‹ Back** returns to the same page.
