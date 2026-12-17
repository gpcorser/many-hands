# Manual test checklist

Run these on real devices. The automated tests cover rules, migration and the main flows in desktop Chrome with phone emulation. They do not cover real touch screens, on-screen keyboards, installation, or iOS Safari.

Acceptance accounts: **A = `gcorser@gmail.com`** (organization owner) and **B = `gpcorser@svsu.edu`** (organization admin). On the live app, use their real passwords; `password123` exists only in the emulator. For the restriction checks below, also use a third, ordinary account (in the emulator: `sam@example.com`, plus `olive@example.com` as an outsider). The emulator preview starts with this setup already in place (`docs/local-preview.md`). On the live app, the setup steps under "Clean initialization" in `docs/migration.md` create it.

## Two-account phone check

Use phone A (account A) and phone B (account B), or one phone plus a private window.

1. **A:** Projects → New organization "Test Club" → New project "Spring clean-up".
2. **A:** Add task. Type only "Buy trash bags". It appears under *Needs someone*.
3. **A:** Projects → Members and invitations → invite B's email to "Spring clean-up" as Contributor. Copy the link.
4. **B:** Sign up with that email. Today shows "You aren't in any projects yet". **Signing up granted nothing.**
5. **B:** Me → Invitations shows "Confirm your email first". Open the Firebase email, tap the link, return, and tap **I've confirmed it**. Then **Accept and join**.
6. **B:** The project opens. Tap **Take it** on "Buy trash bags". The row shows a ✓ button.
7. **B:** Open the task → **Need help** → "Need a ride" → *Ask for help*. Status shows **Waiting**.
8. **A:** Refresh the project. The task shows *Waiting*, and its history says "B asked for help: Need a ride". Nothing was sent to A's phone (expected: no notifications).
9. **B:** Open the task → **Done**.
10. **A:** People → B shows the task under recently updated. Me → Start my private list → add "Dentist".
11. **B:** Confirm that B can't see "Dentist" anywhere (Today, My tasks, Projects, A's person view).
12. **A:** Projects → Members and invitations → remove B. **B:** Refresh. The project and its tasks are gone.
13. **B:** Me → Log out. **A** (on B's phone): log in. None of B's data appears.

## Phone layout (each screen: Today, My tasks, Projects, a project, a task, People, a person, Org, Me, Calendar, Messages)

- [ ] No sideways scrolling at the phone's normal text size and at the largest text size.
- [ ] Every button is easy to hit with a thumb. Nothing sits closer than about a finger-width.
- [ ] While typing in any field, the on-screen keyboard doesn't hide the field. The tab bar and assistant button step aside.
- [ ] The last item on each screen can be scrolled above the tab bar and the assistant button.
- [ ] Dark mode (Me → Dark mode): text is readable on every screen.
- [ ] VoiceOver (iOS) or TalkBack (Android): the tab names, "Add task", "Mark … done" and "Take it" are announced clearly.

## Messages

- [ ] A and B (who share an organization) can message each other from People → person → Message.
- [ ] After B is removed from the organization, B still sees the old messages but gets "no longer share an organization" and no Send box.

## After the production release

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
