"use client";
// Shrinks bill photos in the browser before upload so each fits comfortably in the free
// Firestore storage (one document ≤ 1 MB). Text on bills stays readable at 1600 px.

const TARGET_BYTES = 350_000;
const HARD_MAX = 900_000;

export async function compressImage(input: Blob): Promise<Uint8Array> {
  const bitmap = await createImageBitmap(input, { imageOrientation: "from-image" } as ImageBitmapOptions).catch(() => createImageBitmap(input));
  let maxSide = 1600;
  let quality = 0.78;
  for (let attempt = 0; attempt < 8; attempt++) {
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const w = Math.max(1, Math.round(bitmap.width * scale));
    const h = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const g = canvas.getContext("2d")!;
    g.fillStyle = "#fff"; // transparent PNGs → white background
    g.fillRect(0, 0, w, h);
    g.drawImage(bitmap, 0, 0, w, h);
    const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/jpeg", quality));
    if (blob && (blob.size <= TARGET_BYTES || (attempt >= 3 && blob.size <= HARD_MAX))) {
      bitmap.close?.();
      return new Uint8Array(await blob.arrayBuffer());
    }
    if (quality > 0.55) quality -= 0.1;
    else maxSide = Math.round(maxSide * 0.8);
  }
  bitmap.close?.();
  throw new Error("Couldn't shrink this photo enough. Try a smaller image.");
}

export async function prepareUpload(file: File): Promise<{ name: string; data: Uint8Array; originalSize: number }> {
  const isImage = file.type.startsWith("image/") || /\.(jpe?g|png|webp|heic|heif|gif)$/i.test(file.name);
  if (isImage && file.type !== "image/gif") {
    try {
      const data = await compressImage(file);
      return { name: file.name.replace(/\.(png|webp|heic|heif|jpeg)$/i, ".jpg"), data, originalSize: file.size };
    } catch {
      // Fall through: the engine will explain why the original can't be stored.
    }
  }
  return { name: file.name, data: new Uint8Array(await file.arrayBuffer()), originalSize: file.size };
}
