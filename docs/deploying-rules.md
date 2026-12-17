# Deploying Firestore rules

`firestore.rules` in this repository is the source of truth for the live app's security rules.
The only production project is **`many-hands-7ebea`**. Always name it explicitly.

Rules are **not deployed automatically**. Merging to `main` publishes the app (GitHub Pages) but never the rules. Deploy them yourself with the Firebase CLI, as below, after the change is merged.

## CLI procedure (Windows PowerShell)

Use `npx.cmd`, because PowerShell may block the `npx.ps1` launcher. Run from the repository folder:

```powershell
# 1. Deploy exactly what is on main, with no local edits.
git checkout main
git pull
git status --short                      # must print nothing

# 2. The rules must pass their tests (needs Java 21; see docs/local-preview.md).
npm.cmd run test:rules

# 3. Sign in with a Google account that can deploy to many-hands-7ebea (Owner or Editor).
#    This opens a browser. No key file is involved.
npx.cmd firebase login

# 4. Validate on Firebase's servers without releasing anything.
npx.cmd firebase deploy --only firestore:rules --project many-hands-7ebea --dry-run

# 5. Release.
npx.cmd firebase deploy --only firestore:rules --project many-hands-7ebea

# 6. On a shared or university computer, sign out again.
npx.cmd firebase logout
```

Step 5 should end with `released rules firestore.rules to cloud.firestore` and `Deploy complete!`.

**Undo:** Firebase console → Firestore Database → Rules keeps a history of releases, and you can restore the previous one there. Then fix `firestore.rules` through a pull request and redeploy, so the repository and the live rules match again.

**Order with app changes:** if a pull request changes both the rules and the app, consider whether the old app works with the new rules and the other way round. See `docs/migration.md`, section 3.

## Automated deployment (not configured)

`.github/workflows/deploy-firestore-rules.yml` can deploy the rules from GitHub, but it is **manual only** and needs credentials that don't exist yet:

- It runs only from **Actions → Deploy Firestore rules → Run workflow**, and you must type `many-hands-7ebea` to confirm.
- Its first step stops the run before anything else if the target isn't `many-hands-7ebea`, if the confirmation doesn't match, or if the `FIREBASE_SERVICE_ACCOUNT` secret is missing.
- The target is written in the workflow itself. It is never read from `src/firebase.config.js`, which holds a commented-out config for another project.
- `tests/deploy-workflow.test.js` (part of `npm test` and CI) fails if the workflow gains an automatic trigger, reads the project from app source, or names another project.

To turn it on later: create a service account in project `many-hands-7ebea` with the **Firebase Rules Admin** and **Service Usage Consumer** roles. Add its JSON key as the repository secret `FIREBASE_SERVICE_ACCOUNT`, then delete the key file. Making it run automatically on merge again is a separate, deliberate change to the workflow and its test.
