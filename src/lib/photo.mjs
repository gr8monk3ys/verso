import sharp from "sharp";

/** Longer than any place a photo is shown, on a dense phone screen included. */
const LONGEST_SIDE = 2000;

/**
 * A member's photo as it is kept: upright, no larger than it is ever shown,
 * and nothing in the file but the picture. A phone writes the place and time
 * into every photo it takes, and these are served to anyone who can see the
 * sighting, so the original is never stored.
 *
 * @param {Uint8Array} bytes a JPEG, PNG or WebP
 * @returns {Promise<Buffer | null>} a JPEG, or null when the file is not a picture that can be read
 */
export async function preparePhoto(bytes) {
  try {
    // sharp leaves every kind of metadata out unless it is asked to keep it.
    // Phones write files with small faults that every viewer shows; only a real error refuses one.
    return await sharp(bytes, { failOn: "error" })
      .rotate()
      .resize(LONGEST_SIDE, LONGEST_SIDE, { fit: "inside", withoutEnlargement: true })
      .flatten({ background: "#ffffff" })
      .jpeg({ quality: 82 })
      .toBuffer();
  } catch {
    return null;
  }
}
