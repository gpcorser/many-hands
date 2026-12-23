# Local preview on Windows (PowerShell)

Everything here runs on your computer against the **Firebase emulators**. It never touches the real Firebase project and needs no credentials.

## One-time setup

1. **Java 21 or newer** (the Firestore emulator needs it). Check in PowerShell:

   ```powershell
   java -version
   ```

   If it says "not recognized", or a version below 21, install a permanent copy:

   ```powershell
   winget install EclipseAdoptium.Temurin.21.JDK
   ```

   Then **close PowerShell and open a new window** so it picks up the new `PATH`, and check `java -version` again. (Android Studio's built-in Java 17 is too old, and it isn't on `PATH` anyway.)

2. Install the project's packages, in the `many-hands` folder:

   ```powershell
   npm install
   ```

## Preview

```powershell
npm run preview:local
```

This checks Java, starts the emulators (Auth, Firestore and Storage, so profile photos work locally), and sets up the organization "George Corser" (plus a few illustrative sample organizations) the same way it is done on the live app (the clean-initialization path in `docs/migration.md`): each step is made through the app's own code, signed in as each person, under the real security rules. Then it starts the app. When it prints **Ready**, open <http://localhost:5173/many-hands/>.

| Sign in as | Role | Sees on Projects |
| --- | --- | --- |
| `gcorser@gmail.com` | **owner** of "George Corser" (no short label) and of Alano Club (**ALNO**); private list (**GCP**) | three organizations; manages both George Corser projects; Messages shows **1** (an unread message from Sam) |
| `gpcorser@svsu.edu` | **admin** of "George Corser"; **owner** of Meadow Lake Estates Homeowners Association (**MLEHOA**) | George Corser and MLEHOA. MLEHOA is the organization the first account is **not** in |
| `sam@example.com` (synthetic) | ordinary member of George Corser (on "Spring cleanup" only) and of Alano Club | every project in both organizations (organization-wide visibility); can work only on Spring cleanup; "You: Can view" on Newsletter |
| `olive@example.com` (synthetic) | outsider, in no organization | nothing but the get-started screen |

The organization names and labels are illustrative sample data.

The password for all four is `password123`, **in the emulator only**. These emulator accounts are separate from the live ones; never set this password on the live app. A few records in the old format are also loaded, to show that they stay invisible.

You can sign up more accounts; they exist only until you stop. To confirm an email in the emulator (needed to accept an invitation), open <http://127.0.0.1:9099/emulator/v1/projects/demo-many-hands/oobCodes>, copy the `oobLink` for that address into the browser, then tap **I've confirmed it** in the app.

Press **Ctrl+C** to stop. If you close the window instead and port 8080 or 5173 is busy next time, sign out of Windows or end the leftover `java`/`node` processes in Task Manager.

For a phone on the same Wi-Fi, run `npx vite --mode emulator --host` in the preview's place instead. Note that the emulators only listen on this computer, so a phone can load the app but can't sign in. Real-phone testing needs a deployed build.

## Keeping emulator and production apart

| | Emulator (preview, tests) | Production |
| --- | --- | --- |
| Project id | `demo-many-hands` (a `demo-` id can only ever reach emulators) | `many-hands-7ebea` |
| Credentials | **none** | `GOOGLE_APPLICATION_CREDENTIALS` = path to a service-account key kept **outside** the repository |
| Switch | `FIRESTORE_EMULATOR_HOST` is set (`preview:local` and the test scripts set it themselves) | `FIRESTORE_EMULATOR_HOST` must **not** be set |

The migration script refuses a `demo-` project without the emulator, refuses a real project while `FIRESTORE_EMULATOR_HOST` is set, and refuses production without a key. `preview:local` removes `GOOGLE_APPLICATION_CREDENTIALS` from what it runs. Use a separate PowerShell window for production work and close it afterwards, so variables never carry over.

## Tests

```powershell
npm test             # unit tests, no Java needed
npm run test:rules   # Firestore and Storage rules, chat, migration, release-gap and starting-organization tests (emulators)
npm run test:e2e     # browser tests; first run once: npx playwright install chromium
```
