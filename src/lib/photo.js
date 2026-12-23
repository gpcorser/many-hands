// Profile photo helpers. photoPath and photoProblem are pure (unit-tested); preparePhoto needs a browser.

/** Storage path of a photo: the owner's own copy, or the copy for one organization (storage.rules). */
export const photoPath = (uid, orgId = null) => (orgId ? `avatars/orgs/${orgId}/${uid}/photo.jpg` : `avatars/users/${uid}/photo.jpg`);

export const PHOTO_SIZE = 256; // pixels, square
export const PHOTO_INPUT_MAX = 15 * 1024 * 1024; // what the phone may hand us before resizing
export const PHOTO_OUTPUT_MAX = 300 * 1024; // what storage.rules accept
const TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/heic', 'image/heif'];

/** Why a chosen file can't be used, or '' when it can be tried. */
export function photoProblem(file) {
  if (!file) return 'Choose a photo.';
  if (!TYPES.includes(file.type)) return 'Choose a JPEG, PNG, WebP or GIF image.';
  if (file.size > PHOTO_INPUT_MAX) return 'That image is over 15 MB. Choose a smaller one.';
  if (!file.size) return 'That file is empty.';
  return '';
}

/** Centered square crop of a w×h image: { sx, sy, side }. */
export function squareCrop(w, h) {
  const side = Math.min(w, h);
  return { sx: Math.round((w - side) / 2), sy: Math.round((h - side) / 2), side };
}

/**
 * Resizes and compresses a chosen image on the device: a centered square, PHOTO_SIZE pixels, JPEG.
 * Location and camera details are dropped because only pixels are redrawn. Fails with a friendly message
 * when the browser can't read the image (for example some HEIC files).
 * @returns {Promise<Blob>} image/jpeg, at most PHOTO_OUTPUT_MAX bytes
 */
export async function preparePhoto(file) {
  const problem = photoProblem(file);
  if (problem) throw Object.assign(new Error(problem), { code: 'app/photo-invalid', friendly: problem });
  let bitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    const message = 'This phone couldn’t open that image. Try a JPEG or PNG.';
    throw Object.assign(new Error(message), { code: 'app/photo-unreadable', friendly: message });
  }
  const { sx, sy, side } = squareCrop(bitmap.width, bitmap.height);
  const canvas = document.createElement('canvas');
  canvas.width = PHOTO_SIZE;
  canvas.height = PHOTO_SIZE;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff'; // transparent PNGs get a white background, not black
  ctx.fillRect(0, 0, PHOTO_SIZE, PHOTO_SIZE);
  ctx.drawImage(bitmap, sx, sy, side, side, 0, 0, PHOTO_SIZE, PHOTO_SIZE);
  bitmap.close?.();
  for (const quality of [0.85, 0.7, 0.5]) {
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
    if (blob && blob.size <= PHOTO_OUTPUT_MAX) return blob;
  }
  const message = 'That image couldn’t be made small enough. Try another.';
  throw Object.assign(new Error(message), { code: 'app/photo-too-big', friendly: message });
}
