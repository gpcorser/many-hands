# Manual test checklist

Run these on real devices. The automated tests cover rules, migration and the main flows in desktop Chrome with phone emulation. They do not cover real touch screens, on-screen keyboards, installation, or iOS Safari.

Acceptance accounts: **A = `gcorser@gmail.com`** (organization owner) and **B = `gpcorser@svsu.edu`** (organization admin). On the live app, use their real passwords; `password123` exists only in the emulator. For the restriction checks below, also use a third, ordinary account (in the emulator: `sam@example.com`, plus `olive@example.com` as an outsider). The emulator preview starts with this setup already in place (`docs/local-preview.md`). On the live app, the setup steps under "Clean initialization" in `docs/migration.md` create it.

## Two-account phone check

Use phone A (account A) and phone B (account B), or one phone plus a private window.

1. **A:** Projects → New organization "Test Club" → New project "Spring clean-up".
2. **A:** Add task. Type only "Buy trash bags". It appears under *Needs someone*.
3. **A:** Projects → **Invite people** → invite B's email to "Spring clean-up" as Contributor. The confirmation says **nothing has been sent**. Tap **Copy link** and send it to B yourself.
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

## Projects board (phone first)

- [ ] Projects lists every organization you belong to, each with its full name, project count and task count. Counts match what's listed.
- [ ] "Projects" appears once, in a single bar. Task rows start right under it (several visible on a 320–390px phone without scrolling).
- [ ] **⋯ (More)** has New project and New organization, and Invite people only for owners/admins. A plain member doesn't see Invite people.
- [ ] **Search icon** shows the search field with the keyboard up; tapping it again (or Escape) clears and hides it.
- [ ] Phone (320–390px): each task is two lines, task first, then project · person · status; long names end in "…". Nothing is tiny, and there's no sideways scrolling.
- [ ] Tap a task row: the task opens. Tap the orange project name: the project opens.
- [ ] A project with no tasks still has a row ("No active tasks").
- [ ] **View → Include done tasks and archived projects** shows them; off by default. While on, a "Showing done & archived ✕" chip is shown; tapping it turns it off.
- [ ] Search finds an organization by name or short label, a project, a task, and a person's name.
- [ ] Sort (phone: View → Sort by): tap Task twice; the arrow and the order flip, and a "Sorted: Task ↓ ✕" chip appears. Org reorders organizations; other sorts keep each organization together.
- [ ] Collapse an organization with its ▸ button, close the app, reopen it: still collapsed. **View → Expand all** brings everything back.
- [ ] Menus: tap outside or press Escape to close; with a keyboard, Enter opens and focus lands on the first item.
- [ ] Desktop: the five columns Org · Project · Task · Person · Status. The Org cell shows the short label, or the full name cut short with "…" (hover to see it all).
- [ ] Org → **Organization name and short label**: "AL NO" or 11 characters is refused with a message; "ALNO" saves; clearing it saves too.
- [ ] Dark mode: the board is readable; organizations light blue, projects light orange, other accents green/mint.
- [ ] Keyboard (desktop): Tab reaches the triangles, sort headings and links in order; Enter sorts; the focus ring is visible.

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

- [ ] A task panel shows **Status** with four buttons; the current one is filled and announced as pressed.
- [ ] Tap **In progress**: the bar says "To do → In progress" with **Undo**; the history shows "Status: To do → In progress". Undo puts it back and records that too.
- [ ] A sets Done; B then changes the same task (any field); A's Undo says "Not undone: the task changed after your update." and changes nothing.
- [ ] **Post update** on a To do task keeps it To do. **Need help** keeps the status; ticking "Also set status to Waiting" sets Waiting.
- [ ] In My tasks, **Mark done** on a row: the floating bar offers Undo, above the navigation, not covering it.
- [ ] Phone at 320px: the four status buttons are two rows, no word broken.

## People

- [ ] From People (organization X), open someone who is also in Y and Z with you: the page says "In X" and "Also in" with Y and Z's short labels in blue. Tapping a label shows its full name; tapping again hides it (on desktop, hover too).
- [ ] Someone only in X with you: no "Also in" row. Your personal list never appears.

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
