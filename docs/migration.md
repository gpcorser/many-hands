# Migration and deployment

This moves the live single-community data into **one organization** and switches on the new rules and app. Nothing here has been run against production. Do it yourself, in this order.

> **Automatic deploys.** On a push or merge to `main`:
> - `.github/workflows/deploy.yml` builds the app and **publishes it to GitHub Pages**.
> - `.github/workflows/deploy-firestore-rules.yml` runs the rules tests and **deploys `firestore.rules`** whenever that file (or `firebase.json`, the rules tests, or the workflow) changes. This branch changes `firestore.rules`, so **merging it deploys the new rules immediately**.
>
> The new rules hide every task, comment and issue that hasn't been migrated. **Run the migration (step 3) before merging (step 5).** If the order is reversed, nothing is lost, but members see empty screens until the migration runs.

## What the migration does

| Legacy | Becomes |
| --- | --- |
| each `members/{uid}` that isn't banned | `orgMembers/{org}_{uid}`: the owner you name becomes `owner`, console admins become `admin` (unless `--no-admins`), everyone else `member` |
| each `issues/{id}` | `projects/{id}` (same id). A resolved issue becomes an archived project. |
| issue owner, org owner | that project's `manager` |
| every other member | `contributor` on every migrated project (`--project-access all`, the default: matches today's "everyone sees everything"), or nothing (`--project-access owners`) |
| each `tasks/{id}` | same document, gains `orgId`, `projectId` (= old `issueId`), `priority: normal`, `assignedBy: null`, `followUpDate`, `updatedAt` |
| each `comments/{id}` | same document, gains `orgId`, `projectId` |

Tasks whose issue was already deleted, and their comments, stay hidden (they were never visible). Legacy `issues` documents are not deleted. The new rules make them unreadable, and keeping them makes rollback possible.

## 1. Rehearse on the emulator (no Firebase project needed)

```bash
npm run emulators
```

In a second terminal (PowerShell: `$env:FIRESTORE_EMULATOR_HOST="127.0.0.1:8080"`):

```bash
export FIRESTORE_EMULATOR_HOST=127.0.0.1:8080
npm run seed:emulator
npm run migrate -- --project demo-many-hands --org-id alano-club --org-name "Alano Club" --owner-uid <Gina's UID printed above>
npm run migrate -- --project demo-many-hands --org-id alano-club --org-name "Alano Club" --owner-uid <UID> --apply --confirm demo-many-hands
```

Then run `npm run dev:emulator` and sign in as `gina@example.com` or `sam@example.com` (password `password123`).

## 2. Back up production

The migration writes its own JSON backup before changing anything (step 3). Also take an independent backup if you can:

- **Managed export** (needs billing enabled on the Firebase project. Don't enable it just for this):
  `gcloud firestore export gs://<bucket>/pre-orgs-migration --project <project-id>`
- **No billing:** the JSON backup from step 3 is your backup. Copy the folder somewhere private. It contains members' names, emails and phone numbers, so never commit it (`migration-backups/` is gitignored).

## 3. Run the migration against production

1. Find the owner's UID: Firebase console → **Authentication → Users** → copy the **User UID** of the account that should own the organization.
2. Create a service-account key: Google Cloud console → **IAM & Admin → Service accounts** → a key with the **Cloud Datastore User** role. Save it **outside the repository**.
3. Point the script at it (PowerShell: `$env:GOOGLE_APPLICATION_CREDENTIALS="C:\keys\many-hands.json"`):

   ```bash
   export GOOGLE_APPLICATION_CREDENTIALS=/path/outside/repo/key.json
   ```

4. Dry run. This reads only. Check the counts, warnings and skips:

   ```bash
   npm run migrate -- --project <project-id> --org-id <slug, e.g. alano-club> --org-name "<Organization name>" --owner-uid <UID>
   ```

5. Apply. This writes a backup to `migration-backups/<timestamp>-<project-id>/`, migrates in batches, then validates:

   ```bash
   npm run migrate -- --project <project-id> --org-id <slug> --org-name "<Organization name>" --owner-uid <UID> --apply --confirm <project-id>
   ```

6. Validate again any time:

   ```bash
   npm run migrate -- --project <project-id> --org-id <slug> --org-name "<Organization name>" --owner-uid <UID> --validate
   ```

Re-running is safe: documents that already exist are left alone, and a second run plans zero writes.

Create the other organizations (for example *Meadow Lake Estates Homeowners Association* and *Corser Partners*) **in the app** after deploying (Projects → New organization). Only the existing community data needs the script.

## 4. Optional: check before merging

Open a pull request. CI runs unit tests, the build, the rules and migration tests, and the UI tests. CI never deploys.

## 5. Deploy

Merge the pull request into `main`. Both workflows above run automatically. To deploy rules by hand instead: `npx firebase deploy --only firestore:rules --project <project-id>`.

No Firestore composite indexes are required: every query uses only equality filters. If the browser console ever shows a "requires an index" link, open it and create the index.

Firebase Authentication must still have **Email/Password** enabled. Email verification uses Firebase's built-in email template (Authentication → Templates). No paid service is involved.

## 6. Check with two accounts

Follow `docs/manual-test-checklist.md`, section "Two-account phone check".

## Rollback

1. Revert the merge on `main` (this redeploys the previous app and the previous `firestore.rules` through the same workflows), or deploy the old rules by hand from the previous commit.
2. Restore tasks and comments exactly as they were, and delete the documents the migration created:

   ```bash
   npm run migrate -- --project <project-id> --rollback migration-backups/<folder> --confirm <project-id>
   ```

Rollback deletes only the documents listed in that run's `report.json`. Organizations, projects and tasks that people created in the new app after the migration are not deleted. Review them in the console. With the old rules in place, new-format tasks are readable by everyone in the old app, but the old app can't edit them.
