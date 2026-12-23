"use client";

import type { ChangeEvent } from "react";

// A hosted deployment turns away a request over 4.5 MB before Verso sees it, and phones take larger photos than that.
const LARGE = 1_500_000;
const LONGEST_SIDE = 2000;

async function smaller(file: File): Promise<File> {
  const picture = await createImageBitmap(file, { imageOrientation: "from-image" });
  const scale = Math.min(1, LONGEST_SIDE / Math.max(picture.width, picture.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(picture.width * scale);
  canvas.height = Math.round(picture.height * scale);
  canvas.getContext("2d")?.drawImage(picture, 0, 0, canvas.width, canvas.height);
  picture.close();
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.85));
  return blob && blob.size < file.size ? new File([blob], "photo.jpg", { type: "image/jpeg" }) : file;
}

/**
 * The photo field of a sighting. A large photo is made smaller on the phone
 * before it is sent; the server does the same to whatever arrives, so without
 * scripts, or with a picture the browser cannot read, the file goes as it is.
 */
export function PhotoInput({ className }: { className: string }) {
  async function shrink(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file || file.size <= LARGE) return;
    // The form cannot be sent in the moment this takes.
    input.setCustomValidity("Getting your photo ready. Try again in a second.");
    try {
      const chosen = new DataTransfer();
      chosen.items.add(await smaller(file));
      // Another photo may have been picked meanwhile; that one is being prepared by its own call.
      if (input.files?.[0] === file) input.files = chosen.files;
    } catch {
      // Not a picture this browser can read: the server says what is wrong with it.
    } finally {
      input.setCustomValidity("");
    }
  }

  return <input type="file" name="photo" accept="image/*" onChange={(event) => void shrink(event)} className={className} />;
}
