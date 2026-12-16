import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { sendWeeklyDigest } from "@/lib/digest-send";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const digest = (v: string) => createHash("sha256").update(v).digest();

/**
 * The weekly email to the owner, called by Vercel Cron (vercel.json): "Authorization: Bearer <CRON_SECRET>", compared in constant time;
 * with no CRON_SECRET set the route refuses everyone, so a visitor can never trigger it. `?dry=1` builds the digest and sends nothing;
 * `?force=1` sends even if one went out in the last few days. It answers with counts only, never the email itself. A digest that could not
 * be sent answers 5xx so it shows as a failure in Vercel's cron log.
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET?.trim();
  const given = req.headers.get("authorization") ?? "";
  if (!secret || !timingSafeEqual(digest(given), digest(`Bearer ${secret}`))) return new NextResponse("Unauthorized", { status: 401 });
  const q = new URL(req.url).searchParams;
  try {
    const r = await sendWeeklyDigest({ dry: q.get("dry") === "1", force: q.get("force") === "1" });
    const body = { ok: r.status === "sent" || r.status === "dry" || r.status === "too_soon", status: r.status, subject: r.digest.subject, needAttention: r.digest.attention.length, companies: r.digest.summary.companies };
    const http = r.status === "failed" ? 502 : r.status === "not_configured" || r.status === "no_recipient" ? 503 : 200;
    if (http !== 200) console.error(`[digest] not sent: ${r.status}`);
    return NextResponse.json(body, { status: http });
  } catch (e) {
    console.error("[digest]", e instanceof Error ? e.message : "failed");
    return NextResponse.json({ ok: false, status: "error" }, { status: 500 });
  }
}
