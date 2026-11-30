import { createHmac, timingSafeEqual } from "crypto";

function secret(): string {
  const s = process.env.MEDIA_SIGN_SECRET;
  if (!s) throw new Error("MEDIA_SIGN_SECRET is not configured");
  return s;
}

export const DEFAULT_TTL_SECONDS = Number(process.env.MEDIA_URL_TTL_SECONDS || "120");

export function signMedia(id: string, exp: number): string {
  return createHmac("sha256", secret()).update(`${id}.${exp}`).digest("base64url");
}

export function verifyMediaSignature(id: string, exp: number, sig: string): boolean {
  if (!sig || !id || !exp) return false;
  if (Date.now() / 1000 > exp) return false;
  const expected = Buffer.from(signMedia(id, exp));
  const got = Buffer.from(sig);
  if (expected.length !== got.length) return false;
  return timingSafeEqual(expected, got);
}

export function signedMediaPath(id: string, ttlSeconds = DEFAULT_TTL_SECONDS): { url: string; exp: number } {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const sig = signMedia(id, exp);
  return { url: `/api/media/${encodeURIComponent(id)}?exp=${exp}&sig=${sig}`, exp };
}
