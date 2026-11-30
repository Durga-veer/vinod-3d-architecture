/**
 * Shrinks site photos in the browser before upload. Phone cameras produce 5–12 MB files;
 * a 1920 px JPEG at 0.82 quality is typically 300–700 KB and still sharp on any screen.
 */

export const MAX_PHOTO_EDGE = 1920;
export const PHOTO_QUALITY = 0.82;
/** Refuse anything absurd before even trying to decode it. */
export const MAX_SOURCE_BYTES = 25 * 1024 * 1024;
export const ACCEPTED_PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp", "image/heic"];

/** Largest size that fits inside `max`×`max`, keeping the aspect ratio; never upscales. */
export function fitWithin(width: number, height: number, max = MAX_PHOTO_EDGE) {
  if (width <= 0 || height <= 0) return { width: 0, height: 0 };
  const scale = Math.min(1, max / Math.max(width, height));
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}

/**
 * Returns a JPEG Blob no larger than MAX_PHOTO_EDGE on its long side. Falls back to the
 * original file if the browser can't decode it (e.g. HEIC outside Safari), so uploads
 * never get blocked by the optimisation step.
 */
export async function shrinkPhoto(file: File): Promise<Blob> {
  if (file.size > MAX_SOURCE_BYTES) throw new Error("Photo is too large (over 25 MB).");
  let bitmap: ImageBitmap;
  try {
    // respects the camera's EXIF rotation, so portrait shots stay upright
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    return file;
  }
  const { width, height } = fitWithin(bitmap.width, bitmap.height);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    bitmap.close();
    return file;
  }
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/jpeg", PHOTO_QUALITY),
  );
  // keep the original if re-encoding somehow made it bigger
  return blob && blob.size < file.size ? blob : file;
}
