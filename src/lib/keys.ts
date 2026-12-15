import { createHash, createHmac, timingSafeEqual } from "node:crypto";

const need = (name: string) => {
  const v = process.env[name]?.trim();
  if (!v || v.length < 32) throw new Error(`${name} is not set (at least 32 characters)`);
  return v;
};

/**
 * An installation's secret is derived from its id with INSTALL_SECRET_KEY, so nothing secret is stored per installation. Never change that
 * key once installations exist: every installation's reports would be refused (and it would register again as a new one).
 */
export const installSecret = (installId: string) => createHmac("sha256", need("INSTALL_SECRET_KEY")).update(`install:${installId}`).digest("hex");

/** True when `signature` is the HMAC-SHA256 (hex) of the raw request body made with this installation's secret. */
export function validSignature(installId: string, rawBody: string, signature: string): boolean {
  const want = Buffer.from(createHmac("sha256", installSecret(installId)).update(rawBody).digest("hex"));
  const got = Buffer.from(signature);
  return got.length === want.length && timingSafeEqual(got, want);
}

/** A keyed hash of a visitor's address for the rate limits: the address itself is never stored. */
export const addressKey = (bucket: string, address: string) => createHmac("sha256", need("INSTALL_SECRET_KEY")).update(`rate:${bucket}:${address || "unknown"}`).digest("hex");

export const sessionKey = () => createHash("sha256").update(`owner-session:${need("SESSION_SECRET")}`).digest();

/** The visitor's address as the host's proxy reports it (Vercel first). Used only to rate limit. */
export const addressOf = (h: Headers) => (h.get("x-vercel-forwarded-for") ?? h.get("x-forwarded-for") ?? h.get("x-real-ip") ?? "").split(",")[0].trim();
