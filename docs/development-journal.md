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
- **Private messages** still allow a conversation between any two registered uids if someone knows the other uid. The app only reveals uids to people who share an organization. Tying conversations to a shared org would need a schema change to the chat contract.
- **Activity is written by the client** in the same batch as the change. The rules make it append-only and written as yourself, but a member could add a misleading note in their own name. It is a shared log, not a tamper-proof audit trail.
- **Org owners and admins can see project names** (not tasks) for private projects in their organization, so they can manage them. Joining a project to see its tasks is visible on its member list.
- **The `COMMUNITY_NAME` constant** in `src/firebase.config.js` is no longer used.
- **Real devices still need checking:** iOS Safari, on-screen keyboards, installation, screen readers (see `manual-test-checklist.md`).

### Environment notes for students
The Firestore emulator needs **Java 21+**. On this machine, a portable JDK 21 was unzipped and put on `PATH` for the session only. Playwright can use the bundled Chromium (`npx playwright install chromium`) or an installed Chrome (`PW_CHANNEL=chrome`).
