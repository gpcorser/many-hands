# Many Hands

A phone-first shared task system. People belong to **organizations**; organizations contain **projects**; projects contain **tasks**. Everyone in an organization can see all of its projects and tasks; working on a project's tasks needs a place on that project. Each person also gets an optional private personal workspace. The home screen, **Today**, shows what's overdue, due today, and due for follow-up.

Built with Vite, React, React Router (HashRouter), Firebase Authentication, and Cloud Firestore. There is no custom server: `firestore.rules` enforces who can see and change what. It is hosted on GitHub Pages.

**Upgrading an existing single-community deployment?** Read [docs/migration.md](docs/migration.md) **before** merging. Merging to `main` deploys the new rules automatically, and they hide data until it has been migrated.

More: [requirements](docs/requirements.md) · [architecture decisions and exact permissions](docs/architecture-decisions.md) · [development journal](docs/development-journal.md) · [manual test checklist](docs/manual-test-checklist.md).

## Set it up

Follow these steps in order. You need a Google account and a GitHub account.

### 1. Create the Firebase project and copy the config

1. Go to <https://console.firebase.google.com> and click **Create a project**. Google Analytics is not needed.
2. On the project overview page, click the **Web** icon (`</>`) to add a Web app. Name it `Many Hands`. Leave Firebase Hosting unchecked.
3. Firebase shows a `firebaseConfig` object. Copy its values into [`src/firebase.config.js`](src/firebase.config.js), replacing every `YOUR_...` placeholder.
These web config values are public by design, so it's fine to commit them. Never commit a service-account key or any other secret.

### 2. Enable email and password sign-in

In the Firebase console, go to **Build > Authentication > Get started > Sign-in method**. Click **Email/Password**, turn on the first toggle, and click **Save**.

### 3. Create the Firestore database and publish the rules

1. Go to **Build > Firestore Database > Create database**. Pick a location near your members and start in **production mode**.
2. Publish `firestore.rules` using **one** of these options.

**Option A: Firebase CLI**

```bash
npm install
```

```bash
npx firebase login
```

```bash
npx firebase deploy --only firestore:rules --project YOUR_PROJECT_ID
```

**Option B: copy and paste in the console**

Open **Firestore Database > Rules**, replace everything in the editor with the contents of [`firestore.rules`](firestore.rules), and click **Publish**.

**After setup: deploying rule changes**

Change rules only by editing `firestore.rules` and committing; edits made in the console get overwritten by the next deploy. Merging to `main` does **not** deploy rules. Deploy them with the Firebase CLI as described in [docs/deploying-rules.md](docs/deploying-rules.md). This repository's production project is `many-hands-7ebea`.

[`.github/workflows/deploy-firestore-rules.yml`](.github/workflows/deploy-firestore-rules.yml) is manual only. It deploys only to the project named in the workflow (`many-hands-7ebea`) and refuses to run until the `FIREBASE_SERVICE_ACCOUNT` secret is configured. If you fork this repository for your own Firebase project, change the project id in that workflow and in its test (`tests/deploy-workflow.test.js`).

### 4. Authorize your GitHub Pages domain

Go to **Authentication > Settings > Authorized domains > Add domain** and add `<username>.github.io`, using your GitHub username.

### 5. Push to GitHub and turn on Pages

1. Create a repository on GitHub. Naming it `many-hands` is simplest, but any name works because the deploy workflow reads the name automatically.
2. Commit your edited `src/firebase.config.js`, then push:

   ```bash
   git remote add origin https://github.com/<username>/many-hands.git
   ```

   ```bash
   git push -u origin main
   ```

3. In the repository, go to **Settings > Pages > Build and deployment > Source** and choose **GitHub Actions**.
4. Open the **Actions** tab. If the first run failed because Pages wasn't on yet, click **Re-run all jobs**.

Your site will be at `https://<username>.github.io/<repo-name>/`. Every later push to `main` deploys automatically.

### 6. Verify it works

Follow the two-account check in [docs/manual-test-checklist.md](docs/manual-test-checklist.md). In short: account A creates an organization and a project and invites B's email; B signs up, confirms the email, accepts, and works a task; B sees all of the organization's projects but can change only their own; B never sees A's private list; removing B revokes access immediately. To confirm the server enforces this, run the rules tests below.

### 7. App admins (optional)

App admins can only lift app-wide bans from the **Admin** page. They have **no** access to any organization's data. Organizations are run by their own owners and administrators. To make someone an app admin, add a document with their UID to the `admins` collection in the Firestore console.

## Run the tests

The emulator tests need Java 21 or newer. The first run downloads the emulator.

```bash
npm install
npm test             # unit tests (no emulator)
npm run test:rules   # rules, chat (incl. read/unread), task status, project move, migration and release tests (Firestore emulator)
npm run test:e2e     # UI tests in Chromium at phone and desktop sizes (Auth + Firestore emulators)
```

For `test:e2e`, install a browser once with `npx playwright install chromium`, or use an installed Chrome with `PW_CHANNEL=chrome`.

## Run it locally

Simplest (Windows, macOS or Linux): `npm run preview:local`. It checks Java, then runs the emulators, sets up a test organization with sample accounts, and starts the app in one go. Step by step for Windows: [docs/local-preview.md](docs/local-preview.md).

To run the pieces yourself (no Firebase project needed): Start the emulators in one terminal:

```bash
npm run emulators
```

Optionally load the test organization and accounts with `npm run seed:emulator` (see [docs/local-preview.md](docs/local-preview.md)). Then start the app in a second terminal and open <http://localhost:5173/many-hands/>:

```bash
npm run dev:emulator
```

To check a production build:

```bash
npm run build
```

```bash
npm run preview
```

## Data model

| Collection | Fields |
| --- | --- |
| `members/{uid}` | `name`, `email`, `phone`, `createdAt`, optional `photo` (a version number when a profile photo is saved; the image is in `profilePhotos`/`orgPhotos`). Private: only the owner can read it. |
| `orgs/{orgId}` | `name`, `kind` (`org` or `personal`), `ownerId`, `createdAt`, and optional `shortLabel` (1–10 letters or digits, a display value only). A personal workspace's id is `personal-{uid}`. |
| `orgMembers/{orgId}_{uid}` | `orgId`, `uid`, `role` (`owner`, `admin`, `viewer`; legacy `member` = viewer, ADR-018), directory card `name`/`email`/`phone`/optional `photo` (version number, set only by that person), `addedBy`, `createdAt`, `viaInvite` |
| `projects/{id}` | `orgId`, `name`, `description`, `status` (`active`, `archived`), `dueDate`, `createdBy`, `createdAt`, `updatedAt`, optional `shortLabel` (same format as an organization's; shown in Tight display; not unique) |
| `projectMembers/{projectId}_{uid}` | `projectId`, `orgId`, `uid`, `role` (`manager`, `contributor`; legacy history only, grants nothing since ADR-018), `addedBy`, `createdAt`, `viaInvite` |
| `tasks/{id}` | `orgId`, `projectId`, `title`, `description`, `status` (`todo`, `waiting`, `done`; legacy `doing` is still accepted and shown as To Do), `priority` (`low`, `normal`, `high`), `assigneeId`, `assignedBy`, `createdBy`, `createdAt`, `updatedAt`, `dueDate`, `followUpDate`, optional `delegatedTo` (1–80 characters: someone outside Many Hands doing the task; only on a `waiting` or `done` task; Delegated = `waiting` + `delegatedTo`), and `issueId` on migrated tasks |
| `comments/{id}` | `taskId`, `projectId`, `orgId`, `authorId`, `text`, `createdAt` |
| `activity/{id}` | `taskId`, `projectId`, `orgId`, `actorId`, `type`, `text`, `createdAt` (append-only) |
| `invites/{id}` | `orgId`, `orgName`, `projectId`, `projectName`, `email`, `orgRole`, `projectRole`, `invitedBy`, `invitedByName`, `status` (`pending`, `accepted`, `declined`, `revoked`), `createdAt`, `expiresAt`, `acceptedBy`, `acceptedAt` |
| `issues/{id}` | Legacy only. Closed to all access and kept for rollback. |
| `profilePhotos/{uid}` | `jpeg` (base64 of a 128×128 JPEG, at most 20,000 characters), `v` (version). Private: only the owner can read or change it. |
| `orgPhotos/{orgId}_{uid}` | `uid`, `orgId`, `jpeg`, `v`. The copy members of that organization may read, one document at a time (no queries), while the owner is still a member. Written only by the owner; deleted by the owner, or by the organization's owner/admin (removing a member deletes it in the same step). |
| `admins/{uid}`, `bans/{uid}` | App-wide moderation, as before |

Profile photos are small thumbnails in Firestore, under the same rules as the directory card. There are no files and no download links. **Caching limits (accepted):** people who can see a photo can save it, and what a device has already downloaded can't be recalled. Losing access stops new reads at once; the app forgets an organization's photos when it leaves the list and all photos on sign-out (see ADR-016).

All task reads and writes go through `src/services/` (no React), so future agents can reuse them under the same rules.

On a member's profile, **Call** opens the phone app using the saved number, **Email** opens the default mail app, and **Message** opens a private in-app conversation. The in-app conversation feature requires the database contract below and participant-only rules to be deployed by the database owner.

### Chat database contract (required for the in-app chat UI)

The UI expects the database owner to add:

| Path | Fields |
| --- | --- |
| `conversations/{conversationId}` | `participantIds` (two sorted member UIDs), `orgId` (an organization both belong to), `createdAt`, `updatedAt`, `lastMessage`, `lastMessageId`, `lastSenderId` |
| `conversations/{conversationId}/messages/{messageId}` | `senderId`, `text` (1–2000 characters), `createdAt` |

Messages can only be sent between people who currently share the conversation's organization. Sending may re-link a conversation to another organization they share. Conversations created before `orgId` existed stay readable and are linked on their next message. If the two people no longer share any organization, the history stays readable but nothing new can be sent. `conversationId` is the two participant UIDs sorted lexically, URI-encoded (with `~` encoded as `%7E`), then joined with `~`. The database rules must restrict reads to active participants, validate participants and sender identity, make message documents immutable, and require each message creation and conversation-summary update to happen atomically. Until those collections and rules exist, the in-app chat UI will not be able to read or send messages.

## Known limitations

See [docs/development-journal.md](docs/development-journal.md#known-limitations). Comments and activity on a deleted task stay in the database, but they are only ever loaded for a task that exists.
