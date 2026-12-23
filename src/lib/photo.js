// Profile photo helpers. The pure ones are unit-tested; preparePhoto needs a browser.
//
// A photo is a small JPEG thumbnail kept in Firestore under the same rules as the directory card (see
// firestore.rules, orgPhotos): no file storage and no download links, so nothing can be shared around the
// rules. One private copy (profilePhotos/{uid}) and one copy per organization (orgPhotos/{orgId}_{uid}).

/** Id of the copy that members of orgId may read. */
export const orgPhotoId = (orgId, uid) => `${orgId}_${uid}`;

/** The image as an <img> source. */
export const photoSrc = (jpeg) => (jpeg ? `data:image/jpeg;base64,${jpeg}` : null);

export const PHOTO_SIZE = 128; // pixels, square: sharp at the largest avatar (72px) on 2x screens
export const PHOTO_INPUT_MAX = 15 * 1024 * 1024; // what the phone may hand us before resizing
export const PHOTO_OUTPUT_MAX = 15000; // bytes of JPEG; as base64 at most 20,000 characters (firestore.rules)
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
 * @returns {Promise<Blob>} image/jpeg, at most PHOTO_OUTPUT_MAX bytes (turn into text with blobToBase64)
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
  for (const quality of [0.85, 0.75, 0.6, 0.45]) {
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
    if (blob && blob.size <= PHOTO_OUTPUT_MAX) return blob;
  }
  const message = 'That image couldn’t be made small enough. Try another.';
  throw Object.assign(new Error(message), { code: 'app/photo-too-big', friendly: message });
}

/** A Blob's bytes as base64 text (no "data:" prefix), for storing in Firestore. */
export async function blobToBase64(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}
