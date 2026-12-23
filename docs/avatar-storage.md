# Profile photos: Cloud Storage setup and cost

Profile photos are stored in **Cloud Storage for Firebase**. In December 2026 the Many Hands Firebase project
(`many-hands-7ebea`) has **no Storage bucket**: both default bucket names returned 404. Until the setup below
is done, the app works as before. People see initials, and **Save photo** says "Photos aren’t available on
this Many Hands yet. Your initials are shown instead." Nothing is written to Firestore in that case.

Everything is implemented and tested against the local **Storage emulator** (`npm.cmd run test:rules`,
`npm.cmd run test:e2e`, `npm.cmd run preview:local`). No production setup has been done and no billing has
been enabled.

## Why it needs the Blaze plan

Since late 2024, new default buckets (`<project>.firebasestorage.app`) need the pay-as-you-go **Blaze** plan.
On Blaze, buckets in `US-CENTRAL1`, `US-EAST1` or `US-WEST1` include an always-free allowance
(at the time of writing: 5 GB stored, 5,000 uploads and 50,000 downloads/metadata reads per month, and
100 GB of downloads per month). Confirm the current numbers before upgrading:

- https://firebase.google.com/docs/storage/faqs-storage-changes-announced-sept-2024
- https://firebase.google.com/pricing

Upgrading to Blaze needs a billing account. Set a **budget alert** (for example US$1) when you do; a budget
alert notifies you but doesn't cap spending.

## Cost basis

| What | Size or count | Notes |
| --- | --- | --- |
| One photo file | about 15–30 KB (256×256 JPEG, max 300 KB enforced) | Resized on the phone before upload; EXIF/location dropped |
| Copies per person | 1 + number of organizations they're in | Storage rules can only check one organization, so each gets its own copy |
| Storage for 200 people in 2 organizations each | about 200 × 3 × 30 KB ≈ 18 MB | Far inside 5 GB |
| Saving a photo | 1 + N uploads (Class A), 1 Firestore batch write (1 + N documents), plus 1–2 Firestore reads inside the Storage rules per upload | |
| Seeing someone's photo | 1 metadata read (Class B) + 2 Firestore reads inside the Storage rules, once per photo version per visit; then a download of ~30 KB, cached by the browser for a day | |
| Joining a new organization with a photo | 1 download of your own copy + 1 upload + 1 Firestore write | Done automatically by the app |

For a club-sized deployment this stays well inside the free allowance. The cost driver to watch is
**downloads**: each person who opens People or a project page loads each visible photo once per visit
(the browser cache usually serves it after that).

## Setup (when you decide to enable it)

1. **Upgrade to Blaze** in the Firebase console (Project settings → Usage and billing). Add a budget alert.
2. **Create the default bucket**: Build → Storage → Get started. Choose a US region listed above to get the
   free allowance. Start in **production mode** (deny all); the real rules come in step 4.
3. **Allow Storage rules to read Firestore.** `storage.rules` checks organization membership and bans with
   `firestore.exists()`. The first deploy (step 4) asks to grant the Storage service agent read access to
   Firestore; answer yes. The console shows the same prompt.
4. **Deploy the Storage rules** from the reviewed commit (PowerShell, after `firebase login`):
   ```powershell
   npx.cmd firebase deploy --only storage --project many-hands-7ebea
   ```
   This touches only `storage.rules`. It doesn't change the Firestore rules or any data.
5. **Set CORS on the bucket** so the app can read the owner's own copy when it copies a photo into a newly
   joined organization (`getBytes`). Displaying photos doesn't need this, because `<img>` loads aren't CORS
   requests. Use the bucket name shown in the Storage page:
   ```powershell
   gcloud storage buckets update gs://many-hands-7ebea.firebasestorage.app --cors-file=storage-cors.json
   ```
   `storage-cors.json` (repository root) allows only `GET` from `https://gpcorser.github.io`.
6. **Check it**: Me → Edit profile → Choose photo → Save photo, then open People as another member of the
   same organization. The photo should appear; Remove photo brings initials back.

**Rollback**: deploying a deny-all `storage.rules` (or deleting the bucket) turns photos off. People see
initials again because every failure falls back to initials. The Firestore `photo` numbers left on
profiles are harmless (a version number, no image data).

## Privacy model and known limits

- Only the account itself can upload, replace or delete its photos (rules), and banned accounts can't upload.
- An organization's copy can be read only by **signed-in members of that organization while the photo's
  owner is also a member**. This is the same audience as the directory card. The own copy is readable only by
  the owner. Personal workspaces have one member, so nobody else sees that copy.
- Firestore holds only a version number (`photo`, milliseconds) on `members/{uid}` and on each
  `orgMembers` card. No images or links are stored in Firestore or Git.
- **Download links are bearer links.** The app gets them through the rules, but a link that someone copied
  keeps working until the file is replaced or removed. After a person leaves (or is removed from) an
  organization, new link requests are refused, but that organization's copy isn't deleted until the person
  saves or removes their photo again (only the owner may delete it). Removing the photo deletes every copy.
- Images are re-encoded on the device, so anything hidden in the original file (location, camera details,
  embedded scripts in SVG, which isn't accepted anyway) is not uploaded. Some HEIC photos can't be decoded by
  every browser. Those get "This phone couldn’t open that image. Try a JPEG or PNG."
