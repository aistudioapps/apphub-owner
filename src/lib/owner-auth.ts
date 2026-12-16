import { createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { ownerState } from "@/db/schema";
import { addressKey, addressOf, sessionKey } from "@/lib/keys";
import { hitsIn, recordHit } from "@/lib/limits";

/**
 * The owner signs in with an email, a password and a one-time code from an authenticator app. There is one owner, set in the hosting
 * settings (OWNER_EMAIL, OWNER_PASSWORD_HASH, OWNER_TOTP_SECRET: see `npm run owner:init`), so there is no sign-up page and no account
 * table to attack. A signed, httpOnly, SameSite=Strict cookie keeps the sign-in for 12 hours.
 */
export const COOKIE = "owner_session";
const SESSION_SECONDS = 12 * 60 * 60;

const b32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
export function base32Decode(s: string): Buffer {
  let bits = 0, value = 0;
  const out: number[] = [];
  for (const c of s.toUpperCase().replace(/[\s=]/g, "")) {
    const i = b32.indexOf(c);
    if (i < 0) throw new Error("bad base32");
    value = (value << 5) | i;
    bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}
export function base32Encode(buf: Buffer): string {
  let bits = 0, value = 0, out = "";
  for (const b of buf) {
    value = (value << 8) | b; bits += 8;
    while (bits >= 5) { out += b32[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  return bits ? out + b32[(value << (5 - bits)) & 31] : out;
}

/** The 6-digit code for a 30-second step (RFC 6238, SHA-1, as every authenticator app does it). */
export function totp(secret: string, step: number): string {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(step));
  const h = createHmac("sha1", base32Decode(secret)).update(msg).digest();
  const o = h[h.length - 1] & 15;
  const n = ((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(n % 1_000_000).padStart(6, "0");
}
/** The step whose code matches (this one or the one either side), or null. */
export function matchingStep(secret: string, code: string, nowMs = Date.now()): number | null {
  if (!/^\d{6}$/.test(code)) return null;
  const now = Math.floor(nowMs / 30_000);
  for (const s of [now, now - 1, now + 1]) if (totp(secret, s) === code) return s;
  return null;
}

/** `scrypt$<salt>$<hash>` (base64url). Made by `npm run owner:init`. */
export function hashPassword(password: string): string {
  const salt = randomBytes(16);
  return `scrypt$${salt.toString("base64url")}$${scryptSync(password, salt, 64).toString("base64url")}`;
}
export function checkPassword(password: string, stored: string): boolean {
  const [kind, salt, hash] = stored.split("$");
  if (kind !== "scrypt" || !salt || !hash) return false;
  const want = Buffer.from(hash, "base64url");
  if (want.length < 16) return false;
  const got = scryptSync(password, Buffer.from(salt, "base64url"), want.length);
  return got.length === want.length && timingSafeEqual(got, want);
}

const sign = (body: string) => createHmac("sha256", sessionKey()).update(body).digest("base64url");
export function makeSession(nowMs = Date.now()): string {
  const body = Buffer.from(JSON.stringify({ e: Math.floor(nowMs / 1000) + SESSION_SECONDS })).toString("base64url");
  return `${body}.${sign(body)}`;
}
export function sessionValid(token: string | undefined, nowMs = Date.now()): boolean {
  if (!token) return false;
  const [body, mac] = token.split(".");
  if (!body || !mac) return false;
  const want = Buffer.from(sign(body)), got = Buffer.from(mac);
  if (got.length !== want.length || !timingSafeEqual(got, want)) return false;
  try { return (JSON.parse(Buffer.from(body, "base64url").toString()) as { e: number }).e * 1000 > nowMs; } catch { return false; }
}

/** For every page and action: sends anyone not signed in to /login. */
export async function requireOwner(): Promise<void> {
  if (!sessionValid((await cookies()).get(COOKIE)?.value)) redirect("/login");
}

/**
 * Failed sign-ins allowed in 15 minutes from one address. The ALL limit is only a safety net against a flood: it must stay high, because
 * once it is reached nobody (the owner included) can sign in, so a low one would let a stranger lock the owner out. Guessing is already
 * hopeless: it takes the password AND a one-time code.
 */
const FAILS_PER_ADDRESS = 8;
const FAILS_ALL = 500;
const WINDOW = 15 * 60;

/** Checks the three things (email, password, code) in one go, always doing all the work and giving one answer, so nothing says which was wrong. */
export async function signIn(email: string, password: string, code: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const addr = addressKey("owner-login", addressOf(await headers()));
  if ((await hitsIn("owner-login-fail", addr, WINDOW)) >= FAILS_PER_ADDRESS || (await hitsIn("owner-login-fail", "all", WINDOW)) >= FAILS_ALL) {
    return { ok: false, error: "Too many attempts. Wait 15 minutes." };
  }
  const wantEmail = (process.env.OWNER_EMAIL ?? "").trim().toLowerCase();
  const hash = process.env.OWNER_PASSWORD_HASH ?? "";
  const totpSecret = process.env.OWNER_TOTP_SECRET ?? "";
  const emailOk = !!wantEmail && email.trim().toLowerCase() === wantEmail;
  const passOk = checkPassword(password, hash || "scrypt$x$x");
  const step = totpSecret ? matchingStep(totpSecret, code.trim()) : null;
  let fresh = false;
  if (step !== null) {
    // One code works once: remember the newest step used, and refuse that step or any older one.
    const [row] = await db.select().from(ownerState).where(eq(ownerState.key, "last_totp_step"));
    fresh = !row || Number(row.value) < step;
    if (fresh && emailOk && passOk) {
      await db.insert(ownerState).values({ key: "last_totp_step", value: String(step) })
        .onConflictDoUpdate({ target: ownerState.key, set: { value: sql`${String(step)}` } });
    }
  }
  if (emailOk && passOk && step !== null && fresh) return { ok: true };
  // Email and password right and the code right but already used (a second click, or the same code typed twice): not a guess, so it is not counted against the limits.
  if (emailOk && passOk && step !== null && !fresh) {
    console.warn("[login] the one-time code was already used");
    return { ok: false, error: "That code was already used. Wait for the next one (up to 30 seconds) and try again, once." };
  }
  // For the owner reading the hosting logs only (yes/no, never a value): which of the three was wrong, or which setting is missing.
  console.warn(`[login] refused: settings email ${wantEmail ? "set" : "MISSING"}, password hash ${hash ? "set" : "MISSING"}, code secret ${totpSecret ? "set" : "MISSING"} | email ${emailOk ? "ok" : "WRONG"}, password ${passOk ? "ok" : "WRONG"}, code ${step === null ? "WRONG" : fresh ? "ok" : "ALREADY USED"}`);
  await Promise.all([recordHit("owner-login-fail", addr), recordHit("owner-login-fail", "all")]);
  return { ok: false, error: "Sign-in failed." };
}
