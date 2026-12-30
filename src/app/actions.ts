"use server";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath, updateTag } from "next/cache";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { companies, installs } from "@/db/schema";
import { sendWeeklyDigest } from "@/lib/digest-send";
import { COOKIE, makeSession, requireOwner, signIn } from "@/lib/owner-auth";

const text = (f: FormData, k: string, max = 120) => String(f.get(k) ?? "").trim().slice(0, max);
const uuid = (v: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

/** A broken setting (a missing secret, a database that will not connect) must show as a message on the page, not as a button that does nothing. */
const SETUP_PROBLEM = "The dashboard is not set up correctly (a setting or the database). Open Vercel > Logs for the exact reason.";

export async function login(formData: FormData) {
  let session = "";
  let error: string | null = null;
  try {
    const res = await signIn(text(formData, "email", 200), String(formData.get("password") ?? "").slice(0, 200), text(formData, "code", 12));
    if (res.ok) session = makeSession();
    else error = res.error;
  } catch (e) {
    console.error("[login]", e instanceof Error ? e.message : "failed");
    error = SETUP_PROBLEM;
  }
  if (error) redirect(`/login?error=${encodeURIComponent(error)}`);
  const proto = (await headers()).get("x-forwarded-proto");
  const secure = proto ? proto === "https" : process.env.NODE_ENV === "production";
  (await cookies()).set(COOKIE, session, { httpOnly: true, sameSite: "strict", secure, path: "/", maxAge: 12 * 60 * 60 });
  redirect("/");
}

export async function logout() {
  (await cookies()).delete(COOKIE);
  redirect("/login");
}

/** Attach an install to a company (existing, or a new one by name), or detach it (no company). */
export async function attachInstall(formData: FormData) {
  await requireOwner();
  const id = text(formData, "installId");
  if (!uuid(id)) return;
  const existing = text(formData, "companyId");
  const fresh = text(formData, "newName", 80);
  let companyId: string | null = null;
  if (fresh) {
    const [c] = await db.insert(companies).values({ name: fresh }).onConflictDoUpdate({ target: companies.name, set: { name: fresh } }).returning({ id: companies.id });
    companyId = c.id;
  } else if (uuid(existing)) companyId = existing;
  const product = text(formData, "product") === "erp" ? "erp" : "apphub";
  await db.update(installs).set({ companyId, product, label: text(formData, "label", 40) || null }).where(eq(installs.id, id));
  revalidatePath("/", "layout");
  updateTag("owner");
}

/** Switch one installation's reporting off (it then answers 410 and stops counting) or back on. */
export async function setStopped(formData: FormData) {
  await requireOwner();
  const id = text(formData, "installId");
  if (!uuid(id)) return;
  await db.update(installs).set({ stopped: text(formData, "stopped") === "1" }).where(eq(installs.id, id));
  revalidatePath("/", "layout");
  updateTag("owner");
}

/** The "Email me this now" button: sends this week's digest to the owner at once, even if the weekly one already went out. */
export async function sendDigestNow() {
  await requireOwner();
  let result = "failed";
  try { result = (await sendWeeklyDigest({ force: true })).status; } catch (e) { console.error("[digest]", e instanceof Error ? e.message : "failed"); }
  redirect(`/digest?r=${result}`);
}

export async function renameCompany(formData: FormData) {
  await requireOwner();
  const id = text(formData, "companyId");
  const name = text(formData, "name", 80);
  if (!uuid(id) || !name) return;
  await db.update(companies).set({ name, note: text(formData, "note", 400) || null }).where(eq(companies.id, id)).catch(() => undefined);
  revalidatePath("/", "layout");
  updateTag("owner");
}
