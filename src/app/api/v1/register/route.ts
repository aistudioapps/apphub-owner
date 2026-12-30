import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { gt, sql } from "drizzle-orm";
import { db } from "@/db";
import { installs } from "@/db/schema";
import { registerSchema } from "@/lib/contract";
import { addressKey, addressOf, installSecret } from "@/lib/keys";
import { overLimit } from "@/lib/limits";

export const dynamic = "force-dynamic";

/**
 * A new App Hub installation introduces itself (no sign-in: it has nothing yet). It gets a random install id and a secret that signs every
 * later report. Rate limited per address and overall, so it cannot be used to fill the database. It shows up in the dashboard as an
 * unlabelled install until the owner attaches a company; unlabelled installs are kept out of every company total.
 */
export async function POST(req: Request) {
  try {
    if (await overLimit("register", addressKey("register", addressOf(req.headers)), 10, 3600)) return NextResponse.json({ error: "slow down" }, { status: 429 });
    const [recent] = await db.select({ n: sql<number>`count(*)::int` }).from(installs).where(gt(installs.firstSeen, sql`now() - interval '1 hour'`));
    if ((recent?.n ?? 0) >= 200) return NextResponse.json({ error: "busy" }, { status: 429 });
    const raw = await req.text();
    if (raw.length > 2000) return NextResponse.json({ error: "too large" }, { status: 413 });
    const parsed = registerSchema.safeParse(JSON.parse(raw || "null"));
    if (!parsed.success) return NextResponse.json({ error: "invalid" }, { status: 400 });
    const id = randomUUID();
    await db.insert(installs).values({ id, appVersion: parsed.data.appVersion, product: parsed.data.product ?? "apphub" });
    return NextResponse.json({ installId: id, secret: installSecret(id) });
  } catch (e) {
    console.error("[register]", e instanceof Error ? e.message : "failed");
    return NextResponse.json({ error: "failed" }, { status: 500 });
  }
}
