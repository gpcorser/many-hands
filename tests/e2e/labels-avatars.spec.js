// PR B: project short labels in Tight display, and profile photos (choose, preview, save, seen by a fellow
// member, remove, revoked on removal from the organization). Against the local emulators only; every name is
// synthetic and the image is drawn in the browser, so no photo is stored in Git.
import { expect, test } from '@playwright/test';

const AUTH = 'http://127.0.0.1:9099';
const stamp = () => `${Date.now()}${Math.floor(Math.random() * 1000)}`;

async function signUp(page, { name, email }) {
  await page.goto('./');
  await page.getByRole('tab', { name: 'Sign up' }).click();
  await page.getByLabel('Your name').fill(name);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Phone').fill('5555550123');
  await page.getByLabel('Password', { exact: true }).fill('password123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible();
}

async function verifyEmail(request, email) {
  const res = await request.get(`${AUTH}/emulator/v1/projects/demo-many-hands/oobCodes`);
  const { oobCodes } = await res.json();
  const code = oobCodes.reverse().find((c) => c.email === email && c.requestType === 'VERIFY_EMAIL');
  expect(code, 'a verification email was sent at sign-up').toBeTruthy();
  await request.get(code.oobLink);
}

// Creating is a visible button (Add project, Add organization); the getting-started screen has New ... buttons.
const ADD_NAME = { 'New organization': 'Add organization', 'New project': 'Add project' };
async function boardAction(page, name) {
  const direct = page.getByRole('button', { name, exact: true });
  // + Project sits on each organization row (ADR-018); the first one is the newest organization's.
  const add = name === 'New project'
    ? page.getByRole('button', { name: /^Add project to / })
    : page.getByRole('button', { name: ADD_NAME[name] || name, exact: true });
  await expect(direct.or(add).first()).toBeVisible();
  if (await direct.first().isVisible()) await direct.first().click();
  else await add.first().click();
}

// Creating a project from a row keeps the list on screen; open the new project by its link.
// The getting-started form opens the new project by itself once the save resolves, which on a slow
// machine can come after the list has already appeared; so retry until the project page is showing.
async function openProject(page, name) {
  const heading = page.getByRole('heading', { level: 1, name });
  const link = page.getByRole('link', { name, exact: true }).first();
  await expect(async () => {
    if (!(await heading.isVisible())) await link.click({ timeout: 2000 });
    await expect(heading).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 60_000 });
}

// A synthetic 640x480 PNG drawn in the page (two colored halves), handed back as file bytes.
async function drawnPng(page) {
  const b64 = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 640; c.height = 480;
    const x = c.getContext('2d');
    x.fillStyle = '#2f855a'; x.fillRect(0, 0, 320, 480);
    x.fillStyle = '#dd6b20'; x.fillRect(320, 0, 320, 480);
    return c.toDataURL('image/png').split(',')[1];
  });
  return { name: 'synthetic.png', mimeType: 'image/png', buffer: Buffer.from(b64, 'base64') };
}

const photoIn = (scope) => scope.locator('.avatar.has-photo img');
const loaded = (img) => img.evaluate((el) => el.complete && el.naturalWidth > 0);

test('project short label: set in settings, validated, shown in Tight display, found by search', async ({ page }) => {
  const id = stamp();
  await signUp(page, { name: 'Lena Label', email: `lena${id}@example.com` });
  await page.goto('./#/projects');
  await boardAction(page, 'New organization');
  await page.getByLabel('Organization name').fill(`Label Club ${id}`);
  await page.getByRole('button', { name: 'Create organization' }).click();
  await boardAction(page, 'New project');
  await page.getByRole('textbox', { name: 'Project name' }).fill('Spring fair and bake sale');
  // Optional at creation, validated like organization labels.
  await page.getByRole('textbox', { name: 'Short label (optional)' }).fill('BAD LABEL');
  await expect(page.getByRole('alert')).toBeVisible();
  await page.getByRole('textbox', { name: 'Short label (optional)' }).fill('');
  await page.getByRole('button', { name: 'Create project' }).click();
  await openProject(page, 'Spring fair and bake sale');

  // Added later in Edit project (owners and administrators).
  await page.getByRole('button', { name: 'Add task' }).first().click();
  const add = page.getByRole('dialog', { name: 'Add task' });
  await add.getByLabel('What needs doing?').fill('Book tables');
  await add.getByRole('button', { name: 'Add task' }).click();
  await expect(add).toBeHidden();
  await page.getByRole('link', { name: 'Edit project Spring fair and bake sale' }).click();
  const settings = page.getByRole('dialog', { name: 'Edit project' });
  await settings.getByRole('textbox', { name: 'Short label (optional)' }).fill('fair-2');
  await expect(settings.getByRole('alert')).toBeVisible();
  await settings.getByRole('button', { name: 'Save' }).click();
  await expect(settings).toBeVisible(); // an invalid label is never saved
  await settings.getByRole('textbox', { name: 'Short label (optional)' }).fill('FAIR');
  await settings.getByRole('button', { name: 'Save' }).click();
  await expect(settings).toBeHidden();
  await expect(page.getByRole('heading', { level: 1, name: 'Spring fair and bake sale' })).toBeVisible(); // back where it was opened

  // Tight display shows it as a small tag beside the project name; normal display shows the name only.
  await page.goto('./#/me');
  await page.getByRole('group', { name: 'Appearance' }).getByRole('switch', { name: 'Tight display' }).click();
  await page.goto('./#/projects');
  await expect(page.locator('.tree-project .short-tag', { hasText: 'FAIR' }).first()).toBeVisible();
  await expect(page.getByRole('link', { name: 'Spring fair and bake sale', exact: true }).first()).toBeVisible();
  await page.goto('./#/me');
  await page.getByRole('group', { name: 'Appearance' }).getByRole('switch', { name: 'Tight display' }).click();
  await page.goto('./#/projects');
  await expect(page.locator('.short-tag')).toHaveCount(0);
  // Search finds the project by its label.
  await page.goto('./#/projects');
  await page.getByRole('button', { name: 'Search' }).click();
  await page.getByRole('searchbox').fill('fair');
  await expect(page.getByRole('link', { name: 'Spring fair and bake sale', exact: true }).first()).toBeVisible();
});

test('profile photo: choose, preview, save; a fellow member sees it; remove brings initials back; removal from the organization revokes it', async ({ browser, request }, info) => {
  test.skip(info.project.name === 'phone', 'two accounts and uploads once is enough; the picker layout is checked in screenshots');
  const id = stamp();
  const owner = await (await browser.newContext()).newPage();
  await signUp(owner, { name: 'Pia Photo', email: `pia${id}@example.com` });
  await owner.goto('./#/projects');
  await boardAction(owner, 'New organization');
  await owner.getByLabel('Organization name').fill(`Photo Club ${id}`);
  await owner.getByRole('button', { name: 'Create organization' }).click();

  // Invite a second person and let them join, so there's someone to see the photo.
  const guestEmail = `gil${id}@example.com`;
  await owner.goto('./#/people');
  await owner.getByRole('button', { name: new RegExp(`^Add member to Photo Club ${id}`) }).click();
  await owner.getByLabel('Member email').fill(guestEmail);
  await owner.getByRole('button', { name: 'Create invitation' }).click();
  await expect(owner.getByRole('status').filter({ hasText: `Invitation created for ${guestEmail}` })).toBeVisible();
  const guest = await (await browser.newContext()).newPage();
  await signUp(guest, { name: 'Gil Guest', email: guestEmail });
  await guest.goto('./#/invites');
  await verifyEmail(request, guestEmail);
  await guest.getByRole('button', { name: "I've confirmed it" }).click();
  await guest.getByRole('button', { name: 'Accept invitation' }).click();
  await expect(guest.getByRole('heading', { level: 1, name: 'All Tasks' })).toBeVisible();
  await guest.goto('./#/people');
  const piaRow = guest.getByRole('link', { name: /Pia Photo · Owner/ });
  await expect(piaRow).toBeVisible();
  await expect(photoIn(piaRow)).toHaveCount(0); // initials until a photo is saved

  // Edit profile: a file that isn't an image is refused with a plain message, nothing uploaded.
  await owner.goto('./#/me/edit');
  const picker = owner.getByRole('region', { name: 'Profile photo' });
  await expect(picker.getByRole('button', { name: 'Choose photo' })).toBeVisible();
  await expect(picker.getByRole('button', { name: 'Remove photo' })).toHaveCount(0);
  await owner.setInputFiles('#photo-file', { name: 'notes.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 synthetic') });
  await expect(picker.getByText('Choose a JPEG, PNG, WebP or GIF image.')).toBeVisible();

  // A real image: resized on the device, previewed, then saved.
  await owner.setInputFiles('#photo-file', await drawnPng(owner));
  const preview = picker.getByRole('img', { name: 'Preview of your new photo' });
  await expect(preview).toBeVisible();
  const dims = await preview.evaluate((el) => [el.naturalWidth, el.naturalHeight]);
  expect(dims).toEqual([128, 128]);
  await picker.getByRole('button', { name: 'Save photo' }).click();
  await expect(picker.getByText('Photo saved.')).toBeVisible();
  await expect(picker.getByRole('button', { name: 'Choose another photo' })).toBeVisible();

  // Shown on Me, and to the fellow member on People (live, no reload).
  await owner.goto('./#/me');
  await expect(photoIn(owner.locator('main')).first()).toBeVisible();
  await expect(photoIn(piaRow)).toBeVisible();
  expect(await loaded(photoIn(piaRow))).toBe(true);

  // Remove: confirmed first, then initials everywhere.
  await owner.goto('./#/me/edit');
  await picker.getByRole('button', { name: 'Remove photo' }).click();
  await picker.getByRole('button', { name: 'Keep it' }).click();
  await expect(picker.getByRole('button', { name: 'Remove photo' })).toBeVisible();
  await picker.getByRole('button', { name: 'Remove photo' }).click();
  await picker.getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(picker.getByText('Photo removed.')).toBeVisible();
  await expect(photoIn(piaRow)).toHaveCount(0);
  await expect(piaRow.locator('.avatar')).toHaveText('PP');

  // Saved again, then Gil is removed from the organization: from then on no photo of Pia reaches Gil.
  await owner.goto('./#/me/edit');
  await owner.setInputFiles('#photo-file', await drawnPng(owner));
  await picker.getByRole('button', { name: 'Save photo' }).click();
  await expect(picker.getByText('Photo saved.')).toBeVisible();
  await expect(photoIn(piaRow)).toBeVisible();
  await owner.goto('./#/org');
  const gilRow = owner.locator('li', { hasText: 'Gil Guest' });
  await gilRow.getByRole('button', { name: 'Remove' }).click();
  await owner.getByRole('alertdialog', { name: 'Remove member?' }).getByRole('button', { name: 'Remove member' }).click();
  await expect(owner.locator('li', { hasText: 'Gil Guest' })).toHaveCount(0);
  await guest.goto('./#/people');
  await expect(guest.getByRole('link', { name: /Pia Photo/ })).toHaveCount(0);
  await expect(guest.locator('.avatar.has-photo')).toHaveCount(0);
  // The app never held a link to copy: photos are only ever shown as inline data, read through the rules.
  const srcs = await owner.locator('.avatar.has-photo img').evaluateAll((imgs) => imgs.map((i) => i.getAttribute('src').slice(0, 23)));
  expect(srcs.every((src) => src === 'data:image/jpeg;base64,')).toBe(true);
});
