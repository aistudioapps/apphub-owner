import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { installs } from "@/db/schema";
import { reportSchema } from "@/lib/contract";
import { saveReport } from "@/lib/ingest";
import { validSignature } from "@/lib/keys";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MAX_BYTES = 4_000_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * An installation's daily report. 401: unknown install or a wrong signature (the installation registers again); 410: the owner has stopped
 * this installation (it stops counting); 400: not the report this dashboard accepts, any extra field included. Sent again for the same
 * day, a report replaces the earlier one.
 */
export async function POST(req: Request) {
  try {
    const id = req.headers.get("x-install-id") ?? "";
    const signature = req.headers.get("x-signature") ?? "";
    if (!UUID.test(id) || !signature) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    const raw = await req.text();
    if (raw.length > MAX_BYTES) return NextResponse.json({ error: "too large" }, { status: 413 });
    if (!validSignature(id, raw, signature)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    const [inst] = await db.select({ id: installs.id, stopped: installs.stopped }).from(installs).where(eq(installs.id, id));
    if (!inst) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    if (inst.stopped) return NextResponse.json({ error: "stopped" }, { status: 410 });
    let json: unknown;
    try { json = JSON.parse(raw); } catch { return NextResponse.json({ error: "invalid" }, { status: 400 }); }
    const parsed = reportSchema.safeParse(json);
    if (!parsed.success) return NextResponse.json({ error: "invalid", detail: parsed.error.issues[0]?.message }, { status: 400 });
    await saveReport(id, parsed.data);
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error("[report]", e instanceof Error ? e.message : "failed");
    return NextResponse.json({ error: "failed" }, { status: 500 });
  }
}
