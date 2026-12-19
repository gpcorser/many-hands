# Release plan

> **History.** This plan covers the December 2026 move to organizations. The clean-initialization path below was carried out on 2026-12-17; the migration path was never run. Later rule changes have their own release steps in `docs/deploying-rules.md`. The organization-wide visibility release is under "Release: organization-wide visibility".
>
> Since that change, every organization member **sees** all of its projects. `--project-access` below now decides only who can **work on** each project.

Nothing here has been run against production. Every step is yours to run.

## 0. Chosen path: clean initialization (no migration)

All current records are disposable test data, so they are **not migrated**. Production switches to the new rules and app, and the starting organization is created in the app itself, the same way any organization is created after go-live.

**Why this path is simpler than migrating:** it needs no service-account key, backup, dry run or catch-up run. It also avoids the in-between states with half-migrated data (sections 2–4), and it uses only code paths the app uses every day. Rolling back is a revert: the old records were never changed. The exact setup is tested under the real rules (`tests/starting-org.test.js`) and is what `npm run preview:local` builds.

**Old records** (`issues`, old-format `tasks` and `comments`) stay in Firestore, untouched and unreadable under the new rules (tested). Existing sign-in accounts and their profiles (`members/{uid}`) keep working. You can delete the old records later in the Firebase console. That isn't part of the release.

**Credentials (one of these, for the rules deploy only):**
- **A.** GitHub repository secret `FIREBASE_SERVICE_ACCOUNT`, used by the "Deploy Firestore rules" workflow. That workflow has **never run in gpcorser/many-hands**, so check *Settings → Secrets and variables → Actions*. If the secret is there, merging deploys everything.
- **B.** No secret: sign in to the Firebase CLI with the Google account that owns `many-hands-7ebea` (a browser sign-in; no key file) and deploy the rules by hand once.

**Steps:**
1. Merge the pull request. "Deploy to GitHub Pages" publishes the app, and "Deploy Firestore rules" runs (it fails at sign-in if the secret is missing).
2. Only if the rules workflow failed or was skipped. Until this is done, the new app shows "Many Hands is being updated":
   ```powershell
   git checkout main; git pull
   npx firebase login
   npx firebase deploy --only firestore:rules --project many-hands-7ebea
   ```
3. At <https://gpcorser.github.io/many-hands/> (close and reopen an installed copy once):
   1. **gcorser@gmail.com**: Projects → New organization "George Corser" → create the test projects.
   2. **gcorser@gmail.com**: Members and invitations → invite `gpcorser@svsu.edu` as **Administrator** → Copy link.
   3. **gpcorser@svsu.edu**: sign in → Me → Invitations → confirm the email (Firebase sends the link) → **I've confirmed it** → Accept.
   4. **gcorser@gmail.com**: in each project → People → add `gpcorser@svsu.edu` as **Project manager**.
   5. For restriction checks, invite one more, ordinary account to a single project as Contributor.
4. Run `docs/manual-test-checklist.md`.

**Rollback:** revert the merge on `main`. If you deployed the rules by hand in step 2, also run step 2 again from the reverted `main`. The old app then works on the untouched old records. Anything created in the new app becomes unreadable under the old rules.

---

The rest of this document describes the **alternative**: migrating the old records into one organization. It's kept for reference and isn't needed for the chosen path (section 1 applies to both).

## 1. What deploys automatically

| Trigger | Workflow | What it does |
| --- | --- | --- |
| Pull request to `main` | `ci.yml` | Tests and build only. **Never deploys.** |
| Push/merge to `main` | `deploy.yml` | Builds the app and **publishes it to GitHub Pages** |
| Manual only (Actions → Run workflow, typing `many-hands-7ebea`) | `deploy-firestore-rules.yml` | Deploys `firestore.rules` to `many-hands-7ebea` only. Refuses to run without the `FIREBASE_SERVICE_ACCOUNT` secret, which isn't configured. **Rules are deployed with the CLI: `docs/deploying-rules.md`.** (Changed after the release; at release time, this workflow ran on push.) |

Merging this branch starts **both** deploy workflows at the same time. They are independent: either can finish first, and either can fail while the other succeeds. Merging is **not** atomic.

## 2. What the migration changes

| Collection | Change |
| --- | --- |
| `orgs/{orgId}` | **created**: one organization |
| `orgMembers/{orgId}_{uid}` | **created**: one per member who isn't banned. Copies of name, email and phone go here. |
| `projects/{issueId}` | **created**: one per issue, with the same id |
| `projectMembers/{issueId}_{uid}` | **created**: managers (issue owner and org owner) plus contributors (everyone, with `--project-access all`) |
| `tasks/{id}` | **fields added only**: `orgId`, `projectId`, `priority`, `assignedBy`, `updatedAt` |
| `comments/{id}` | **fields added only**: `orgId`, `projectId` |
| `members`, `issues`, `admins`, `bans`, `conversations` (+ messages) | **not touched** |

Nothing is deleted or overwritten. Fields the old app writes (title, description, status, assignee, due date, issue) are never written by the migration. So **an edit someone makes in the old app while the migration runs is never lost**. This is tested in "edits made in the old app between planning and writing are not overwritten".

Records the old app *creates* after the migration has read the database (new tasks, issues, comments) aren't in that run. A **catch-up run** moves them after the new rules are live, when the old app can no longer create legacy-shaped records. A task deleted in the old app mid-run is skipped and reported, and everything else still migrates.

## 3. Every in-between state is safe

Each combination below was checked against the emulator; the test that checks it is named in brackets.

| State | Who sees it | Behavior | Secure? |
| --- | --- | --- | --- |
| **A.** Migrated data, **old rules**, old app (after the migration, before rules deploy) | Everyone | Reading works as today, and taking a task works. **Editing a migrated task or comment is refused** ("You don't have permission") because the old rules accept only the old shape. New tasks, issues and comments can still be created; the catch-up run moves them. [`release-gap.test.js`] | Same exposure as today: the old rules still let any signed-in account read all tasks. The new collections (including contact cards) are **not** readable through the old rules. |
| **B.** **New app**, old rules (app deployed first, or the rules deploy failed) | Anyone who loads the new app | A full-screen "**Many Hands is being updated.** Your tasks are safe." with a Try again button. Nothing can be written. [checked in Chrome against the old rules] | Yes |
| **C.** **Old app**, new rules (rules deployed first, the Pages deploy failed, or **an old cached PWA**) | Anyone still running the old version | Every read is refused, so it shows "Loading…" indefinitely. Its writes are refused. [`orgs.rules.test.js`: "the old app (cached PWA) can read nothing…"] | Yes: it can't read or change anything |
| **D.** New app, new rules | Everyone | Normal | Yes |

**Old cached PWA.** The version in production registers its service worker without any "reload when updated" hook. An installed or recently opened copy starts the old version once from its cache, which lands in state C, and downloads the new version in the background. **Closing and reopening the app (or pulling to refresh) fixes it.** This version adds automatic reload-on-update, so future releases won't need that.

## 4. Backups

| | Migration backup (automatic) | Full database backup (optional) |
| --- | --- | --- |
| Made by | `--apply`, before writing anything (also on demand with `--backup-only`, which writes nothing to Firestore) | `gcloud firestore export` (managed export) |
| Covers | `members, issues, tasks, comments, admins, bans, orgs, orgMembers, projects, projectMembers`: **every collection the migration reads or changes** | Every collection and subcollection, including `conversations/*/messages`, `activity` and `invites` |
| Doesn't cover | Conversations and messages, Firebase Auth accounts | Firebase Auth accounts |
| Needs | Nothing extra | **Billing enabled** on the Firebase project and a Cloud Storage bucket (costs money; your decision) |
| Restores | Through `--rollback` (tested on the emulator) | `gcloud firestore import` |
| Where | `migration-backups/<time>-<project>/backup.json` and `report.json`. **`migration-backups/` is git-ignored.** The CLI refuses any other folder inside the repository. | Your bucket |

Both kinds hold members' names, emails and phone numbers. Keep them private. Each run (the first run and each catch-up) writes its own backup folder.

## 5. Controlled release sequence

**Before the day:**
1. Rehearse locally: `npm run preview:local` runs seed → migrate → app on the emulators (see `docs/local-preview.md`).
2. Open the pull request and wait for CI to pass. Don't merge yet.
3. Decide the destination organization, its id slug, the owner UID and `--project-access` (see section 8).
4. Create a service-account key (Google Cloud console → IAM & Admin → Service accounts, role **Cloud Datastore User**). Save it **outside the repository**, for example `C:\keys\many-hands-prod.json`.
5. Tell members: "Many Hands will be updated at TIME for about 15 minutes. Changes may fail during that time. Afterwards, close and reopen the app."

**On the day.** Use a dedicated PowerShell window for production. Never set `FIRESTORE_EMULATOR_HOST` in it:

```powershell
Remove-Item Env:FIRESTORE_EMULATOR_HOST -ErrorAction SilentlyContinue
$env:GOOGLE_APPLICATION_CREDENTIALS = "C:\keys\many-hands-prod.json"
$P = "many-hands-7ebea"
# Find your UID (reads members/ only; prints only the matching profile):
node scripts/migrate-to-orgs.mjs --project $P --find-uid "<the email you sign in to Many Hands with>"
$ORG = @("--project", $P, "--org-id", "george-corser", "--org-name", "George Corser", "--owner-uid", "<UID from the line above>", "--project-access", "owners", "--no-admins")
```

(The commands below call `node` directly, which passes "George Corser" through intact. Checked in PowerShell.)

6. Snapshot (reads only, writes `migration-backups\<time>-many-hands-7ebea-snapshot\backup.json`): `node scripts/migrate-to-orgs.mjs --project $P --backup-only`. *(Optional, costs money)* full backup: `gcloud firestore export gs://<bucket>/pre-orgs --project $P`
7. Dry run. This only reads. Check the counts, warnings and skips: `node scripts/migrate-to-orgs.mjs @ORG`. With `--project-access owners`, it lists every person who is assigned tasks in a project they won't have access to.
8. Migrate. This writes the backup, applies the changes and validates. Production is now in **state A**: `node scripts/migrate-to-orgs.mjs @ORG --apply --confirm $P`
9. Merge the pull request. Watch both runs in **Actions**, "Deploy to GitHub Pages" and "Deploy Firestore rules". For a while you'll see state B or C, depending on which finishes first.
   - **Rules workflow failed:** you're in state B. Fix it and re-run the workflow, or deploy by hand: `npx firebase login`, then `npx firebase deploy --only firestore:rules --project $P`.
   - **Pages workflow failed:** you're in state C. Re-run the workflow from Actions.
10. When both are green, run the catch-up. It moves records the old app created in step 8–9 and **never adds people**. Anyone who signed up in the meantime is listed, so you can invite them properly:

    ```powershell
    node scripts/migrate-to-orgs.mjs @ORG --content-only
    node scripts/migrate-to-orgs.mjs @ORG --content-only --apply --confirm $P
    node scripts/migrate-to-orgs.mjs @ORG --validate
    ```

11. Check with two accounts on phones (`docs/manual-test-checklist.md`). If an installed app shows "Loading…", close and reopen it.
12. Create the other organizations (for example *Meadow Lake Estates Homeowners Association* and *Corser Partners*) in the app: Projects → New organization.
13. Delete or revoke the service-account key. Move the `migration-backups` folders somewhere private.

## 6. Rollback

Use rollback only if the new version can't be fixed forward.

1. Revert the merge on `main`. Both workflows redeploy the old app and the old rules (again in either order; while they're mismatched, people see "Loading…" or edits fail, but nothing is exposed).
2. Undo the migration, **newest run first** (catch-up folders before the first run's folder):

   ```powershell
   node scripts/migrate-to-orgs.mjs --project $P --rollback migration-backups\<folder> --confirm $P
   ```

   The default mode, `undo`, removes only what the migration added and **keeps later edits**. It turns the new status *Waiting* back into *In progress*, because the old app doesn't know *Waiting*. It deletes the organization, projects and memberships that run created. `--rollback-mode exact` instead restores tasks and comments exactly as backed up, which **loses later edits**.
3. Not undone: tasks, invitations, activity and organizations created in the new app. The old rules make them unreadable, and they're listed in the rollback output. The `orgId` that messaging added to conversations stays, which the old rules allow.

Rollback (both modes) and the CLI's backup → apply → rollback round trip are tested on the emulator (`tests/migration.test.js`).

## 7. What the migration does with roles

- The owner UID you give becomes the org `owner`. Console admins (`admins/{uid}`) become org `admin`, unless you pass `--no-admins`. Everyone else becomes `member`. Banned people are left out.
- `--project-access all` (the default) makes everyone a contributor on every migrated project, matching today's "everyone sees everything". `--project-access owners` gives access only to issue owners and the org owner; you then add people per project.

## 8. Decisions needed before release

- **Superseded by section 0 (clean initialization).** If you switch back to migrating: organization *George Corser*, slug `george-corser`, owner `gcorser@gmail.com`, `--project-access owners`. Then add `gpcorser@svsu.edu` as admin and project manager in the app.
- Which account owns it: `--find-uid <email>` (above), cross-checked in Firebase console → Authentication → Users → User UID.
- Whether to enable billing for a full managed export, or rely on the migration backup alone.
- The update time to announce to members.

## 9. Moving a project to another organization

An administrative operation, run from a computer with Admin credentials. It is not something the app can do, and the client rules are not loosened for it (ADR-013). Every step except `--apply` and `--undo` only reads.

**Credentials.** Create a service-account key in Firebase console → Project settings → Service accounts, save it **outside** this repository, and point `GOOGLE_APPLICATION_CREDENTIALS` at it in that terminal only. Delete the key in the console when finished. Never commit or print it.

```powershell
$env:GOOGLE_APPLICATION_CREDENTIALS = "C:\keys\many-hands-7ebea-move.json"   # outside the repo

# 1. Inventory (reads): every matching project, its organization, and what kind each organization is.
node scripts/move-project.mjs --project many-hands-7ebea --find "2004 Arthur" --org-name "Corser Partners" --org-name "George Corser Personal"

# 2. Dry run (reads) with the ids from step 1. It lists every record, who gains and who loses
#    visibility, and which decisions are still needed.
node scripts/move-project.mjs --project many-hands-7ebea --move <projectId> --to <destOrgId>

# 3. Add the decisions it asks for and dry-run again until it says "DRY RUN: N writes planned":
#      --roster-outside keep|remove   --assignees-outside keep|unassign   --pending-invites revoke

# 4. Tell members of both organizations; pick a quiet moment. Then apply (backup → one transaction → validation → catch-up):
node scripts/move-project.mjs --project many-hands-7ebea --move <projectId> --to <destOrgId> <decisions> --apply --confirm <projectId>

# 5. Check (reads):
node scripts/move-project.mjs --project many-hands-7ebea --move <projectId> --to <destOrgId> --validate
Remove-Item Env:\GOOGLE_APPLICATION_CREDENTIALS
```

**What can go wrong, and what happens.**
- *Someone edits the project, a task, a comment or the roster after the dry run:* the transaction sees it and writes **nothing** ("Changed since the dry run"). Run the dry run again.
- *Someone adds a comment or task in the old organization at the same moment:* validation finds it and the catch-up run moves it. After the move the rules refuse new records there.
- *The script stops half-way (network, crash):* the move is one transaction, so it either happened completely or not at all. Re-running is safe: records already in the destination are skipped.
- *Wrong decision afterwards:* undo with the backup folder the apply printed:
  `node scripts/move-project.mjs --project many-hands-7ebea --undo migration-backups/<folder> --confirm <projectId>`.
  It moves every record back (keeping later edits), restores removed members, unassigned assignees and revoked invitations, and deletes the "Moved" history entries. `backup.json` in the same folder holds every affected document as it was, for anything needing a by-hand repair.

Backups contain names and emails: they stay in the git-ignored `migration-backups/` or outside the repository.
