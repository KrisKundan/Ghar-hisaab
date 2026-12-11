// Platform hooks the engine needs but can't implement itself (browser vs test runner).
export const env: {
  /** Returns the bytes of a bundled font file, e.g. "DejaVuSans.ttf". */
  loadFont: (name: string) => Promise<Uint8Array>;
  /** Shrinks an image so it fits in one Firestore document. Absent in tests. */
  compressImage?: (data: Uint8Array, mime: string) => Promise<Uint8Array>;
} = {
  loadFont: async () => {
    throw new Error("Font loader not configured");
  },
};

export function toBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== "undefined") return Buffer.from(bytes).toString("base64");
  let s = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) s += String.fromCharCode(...bytes.subarray(i, i + chunk));
  return btoa(s);
}
