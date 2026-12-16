import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { ownerState } from "@/db/schema";
import { buildDigest, type Digest } from "@/lib/digest";
import { mailConfigured, sendOwnerMail } from "@/lib/mail";
import { companyRows, lastDay, totals } from "@/lib/stats";

const KEY = "digest_last_sent";
/** The scheduler runs weekly; a second call within this long (a retry, a double fire) sends nothing, unless the owner asked for it by hand. */
const MIN_GAP_MS = 5 * 86_400_000;

/** Where the digest goes: DIGEST_TO, or the owner's own sign-in email. */
export const digestRecipient = () => (process.env.DIGEST_TO ?? "").trim() || (process.env.OWNER_EMAIL ?? "").trim();

/** The dashboard's address for the link in the email: OWNER_URL, or the production address Vercel provides. Never anything but http(s). */
export function dashboardUrl(): string | null {
  const raw = (process.env.OWNER_URL ?? "").trim() || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "");
  try { const u = new URL(raw); return u.protocol === "https:" || u.protocol === "http:" ? u.origin : null; } catch { return null; }
}

export async function lastSent(): Promise<Date | null> {
  const [row] = await db.select().from(ownerState).where(eq(ownerState.key, KEY));
  const d = row ? new Date(row.value) : null;
  return d && !Number.isNaN(d.getTime()) ? d : null;
}

/** The digest as of the last complete day, from the same numbers the Overview shows. */
export async function loadDigest(now = Date.now()): Promise<Digest> {
  const D = await lastDay();
  const [companies, t] = await Promise.all([companyRows(D), totals()]);
  return buildDigest({ D, companies, unlabelled: t.unlabelled, stopped: t.stopped, url: dashboardUrl(), now });
}

export type DigestStatus = "sent" | "failed" | "not_configured" | "no_recipient" | "too_soon" | "dry";
export type DigestOutcome = { status: DigestStatus; digest: Digest; to: string };

/**
 * Builds the digest and emails it to the owner. `dry`: build only, send nothing (to see what would go out). `force`: send even if one went out in
 * the last few days (the owner pressing the button). The time of a successful send is remembered; a failed one is not, so the next run tries again.
 */
export async function sendWeeklyDigest({ force = false, dry = false, now = Date.now() }: { force?: boolean; dry?: boolean; now?: number } = {}): Promise<DigestOutcome> {
  const to = digestRecipient();
  const digest = await loadDigest(now);
  if (dry) return { status: "dry", digest, to };
  if (!to) return { status: "no_recipient", digest, to };
  if (!mailConfigured()) return { status: "not_configured", digest, to };
  if (!force) {
    const last = await lastSent();
    if (last && now - last.getTime() < MIN_GAP_MS) return { status: "too_soon", digest, to };
  }
  const res = await sendOwnerMail(to, digest.subject, digest.html, digest.text);
  if (res === "sent") {
    const at = new Date(now).toISOString();
    await db.insert(ownerState).values({ key: KEY, value: at }).onConflictDoUpdate({ target: ownerState.key, set: { value: sql`${at}` } });
  }
  return { status: res, digest, to };
}
