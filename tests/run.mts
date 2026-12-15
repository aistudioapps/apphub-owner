/**
 * Tests of the owner dashboard: the sign-in pieces (one-time codes, password hash, session cookie), storing reports, the statistics
 * (active people, health, modules, retention) on seeded data, and that every page draws with data in it.
 *
 * It WRITES to the database in DATABASE_URL (it empties the installs tables first), so use a scratch one on this machine:
 *   OWNER_TEST_CONFIRM=yes DATABASE_URL=postgres://postgres@127.0.0.1:5432/owner_scratch  (+ the usual secrets)  npm test
 * The dashboard must be running against the same database for the page checks: OWNER_TEST_URL (default http://127.0.0.1:3100).
 */
import { randomUUID } from "node:crypto";

const dbUrl = process.env.DATABASE_URL ?? "";
const local = (() => { try { return ["127.0.0.1", "localhost", "::1", "[::1]"].includes(new URL(dbUrl).hostname); } catch { return false; } })();
if (process.env.OWNER_TEST_CONFIRM !== "yes" || !local) { console.error("Refusing: set OWNER_TEST_CONFIRM=yes and point DATABASE_URL at a scratch database on this machine."); process.exit(2); }
for (const k of ["INSTALL_SECRET_KEY", "SESSION_SECRET"]) if (!process.env[k]) { console.error(`${k} must be set`); process.exit(2); }
const base = process.env.OWNER_TEST_URL ?? "http://127.0.0.1:3100";

const { sql } = await import("drizzle-orm");
const { db } = await import("../src/db");
const auth = await import("../src/lib/owner-auth");
const { saveReport } = await import("../src/lib/ingest");
const { reportSchema } = await import("../src/lib/contract");
const stats = await import("../src/lib/stats");
const keys = await import("../src/lib/keys");

let ok = 0, bad = 0;
const check = (name: string, pass: unknown, extra: unknown = "") => { if (pass) ok++; else bad++; console.log(pass ? "PASS" : "FAIL", name, pass || extra === "" ? "" : `\n   -> ${JSON.stringify(extra)}`); };

// ---- sign-in pieces
check("one-time code: matches the RFC 6238 test vector (SHA-1, 6 digits, step 1)", auth.totp("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ", 1) === "287082", auth.totp("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ", 1));
const sec = auth.base32Encode(Buffer.from("12345678901234567890"));
check("base32 round-trips", sec === "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ" && auth.base32Decode(sec).toString() === "12345678901234567890");
const now = 1_700_000_000_000, step = Math.floor(now / 30_000);
check("one-time code: this step and one either side are accepted, others and non-codes are not",
  [auth.matchingStep(sec, auth.totp(sec, step), now), auth.matchingStep(sec, auth.totp(sec, step - 1), now), auth.matchingStep(sec, auth.totp(sec, step + 5), now), auth.matchingStep(sec, "abc", now)].join() === [step, step - 1, null, null].join());
const h = auth.hashPassword("correct horse");
check("password: right one passes; wrong, empty and malformed hashes fail", auth.checkPassword("correct horse", h) && !auth.checkPassword("wrong", h) && !auth.checkPassword("x", "scrypt$x$x") && !auth.checkPassword("x", "") && h !== auth.hashPassword("correct horse"));
const tok = auth.makeSession(now);
check("session: valid before 12 hours, not after, not when edited or empty",
  auth.sessionValid(tok, now + 1000) && !auth.sessionValid(tok, now + 13 * 3600_000) && !auth.sessionValid(tok.replace(/.$/, (c) => (c === "A" ? "B" : "A")), now + 1000) && !auth.sessionValid("", now) && !auth.sessionValid(undefined, now));
check("install secret: stable per install, different per install, hex", keys.installSecret("a") === keys.installSecret("a") && keys.installSecret("a") !== keys.installSecret("b") && /^[0-9a-f]{64}$/.test(keys.installSecret("a")));
check("signature: only the right secret over the exact body is valid", keys.validSignature("a", "{}", (await import("node:crypto")).createHmac("sha256", keys.installSecret("a")).update("{}").digest("hex")) && !keys.validSignature("a", "{ }", "00") && !keys.validSignature("a", "{}", ""));
check("health: quiet, new, unused, dropping, healthy, waiting", [
  stats.healthOf({ lastSeen: new Date(now - 5 * 86400_000), firstSeen: new Date(now - 90 * 86400_000), wau: 5, wauPrev: 5 }, now),
  stats.healthOf({ lastSeen: new Date(now), firstSeen: new Date(now - 2 * 86400_000), wau: 5, wauPrev: 0 }, now),
  stats.healthOf({ lastSeen: new Date(now), firstSeen: new Date(now - 90 * 86400_000), wau: 0, wauPrev: 0 }, now),
  stats.healthOf({ lastSeen: new Date(now), firstSeen: new Date(now - 90 * 86400_000), wau: 4, wauPrev: 10 }, now),
  stats.healthOf({ lastSeen: new Date(now), firstSeen: new Date(now - 90 * 86400_000), wau: 5, wauPrev: 5 }, now),
  stats.healthOf({ lastSeen: null, firstSeen: null, wau: 0, wauPrev: 0 }, now)].join() === "quiet,new,unused,dropping,healthy,waiting");

// ---- seeded data
for (const t of ["install_outcome_days", "install_user_days", "install_days", "installs", "companies", "rate_hits", "owner_state"]) await db.execute(sql.raw(`delete from ${t}`));
const D = await stats.lastDay();
const dayOf = (back: number) => new Date(Date.parse(`${D}T00:00:00Z`) - back * 86_400_000).toISOString().slice(0, 10);
const mkInstall = async (name: string | null, version: string) => {
  const id = randomUUID();
  await db.execute(sql`insert into installs (id, app_version, first_seen) values (${id}::uuid, ${version}, now() - interval '20 days')`);
  if (name) { await db.execute(sql`insert into companies (name) values (${name}) on conflict (name) do nothing`); await db.execute(sql`update installs set company_id = (select id from companies where name = ${name}) where id = ${id}::uuid`); }
  return id;
};
const report = (days: { back: number; users: string[]; module: string; logins?: number }[], registered: number, modules: string[]) => reportSchema.parse({
  v: 1, appVersion: "release/stable@abc1234", modules,
  days: days.map((d) => ({
    day: dayOf(d.back), registered, newUsers: 0, logins: d.logins ?? d.users.length, failedLogins: 0, anonCalls: 0,
    users: d.users.map((c) => ({ c, m: { [d.module]: [10, 1, 0, 5], hub: [2, 0, 0, 0] } })),
    counts: { "approvals.decided": d.users.length, "auth.logout": 1 },
  })),
});
const acme = await mkInstall("Acme Ltd", "release/stable@aaa1111"), beta = await mkInstall("Beta Co", "release/stable@bbb2222"), gamma = await mkInstall("Gamma Inc", "dev"), loose = await mkInstall(null, "dev");
const codes = (n: number, p = "u") => Array.from({ length: n }, (_, i) => `${p}${String(i + 1).padStart(4, "0")}`);
// Acme: 10 people a day the week before last, 4 people a day this week (dropping)
await saveReport(acme, report([...Array.from({ length: 7 }, (_, i) => ({ back: 13 - i, users: codes(10), module: "approvals" })), ...Array.from({ length: 7 }, (_, i) => ({ back: 6 - i, users: codes(4), module: "approvals" }))], 20, ["approvals", "cabs"]));
// Beta: 5 steady people for 14 days (healthy)
await saveReport(beta, report(Array.from({ length: 14 }, (_, i) => ({ back: 13 - i, users: codes(5, "b"), module: "cabs" })), 8, ["cabs"]));
// Gamma: a few days, then silence (quiet)
await saveReport(gamma, report([{ back: 12, users: codes(2, "g"), module: "hr" }], 5, ["hr"]));
await db.execute(sql`update installs set last_seen = now() - interval '10 days' where id = ${gamma}::uuid`);
await saveReport(loose, report([{ back: 1, users: codes(3, "x"), module: "crm" }], 3, ["crm"]));

const rowsC = await stats.companyRows(D);
const get = (n: string) => rowsC.find((r) => r.name === n)!;
check("stats: three companies, the unlabelled install is left out", rowsC.length === 3 && !rowsC.some((r) => r.name === "x"), rowsC.map((r) => r.name));
check("stats: Acme's active people (yesterday 4, week 4, previous week 10, month 10) and registered 20", get("Acme Ltd").dau === 4 && get("Acme Ltd").wau === 4 && get("Acme Ltd").wauPrev === 10 && get("Acme Ltd").mau === 10 && get("Acme Ltd").registered === 20, get("Acme Ltd"));
check("stats: health: Acme dropping, Beta healthy, Gamma quiet", [get("Acme Ltd").health, get("Beta Co").health, get("Gamma Inc").health].join() === "dropping,healthy,quiet", [get("Acme Ltd").health, get("Beta Co").health, get("Gamma Inc").health]);
check("stats: Beta's week: 5 people, 7 days of sign-ins and calls (each person 10+2 calls a day)", get("Beta Co").wau === 5 && get("Beta Co").logins7 === 35 && get("Beta Co").calls7 === 5 * 7 * 12 && get("Beta Co").errors7 === 5 * 7, get("Beta Co"));
const tot = await stats.totals();
check("stats: totals count the unlabelled install", tot.installs === 4 && tot.unlabelled === 1);
const sr = await stats.series(D, 14);
check("stats: the daily series covers 14 days, newest last, sums labelled companies only", sr.length === 14 && sr[13].day === D && sr[13].active === 9 && sr[0].active === 15, [sr[13], sr[0]]);
const mods = await stats.moduleRows(D);
const mm = Object.fromEntries(mods.map((m) => [m.module, m]));
check("stats: modules: who has them on, who uses them, people and calls", mm.approvals.enabledCompanies === 1 && mm.approvals.users30 === 10 && mm.cabs.users30 === 5 && !mm.crm, mods.map((m) => [m.module, m.enabledCompanies, m.users30]));
const outs = await stats.outcomeRows(D);
check("stats: outcomes are summed", outs.find((o) => o.metric === "approvals.decided")?.last30 === 170 && outs.some((o) => o.metric === "auth.logout"), outs);
const acmeId = rowsC.find((r) => r.name === "Acme Ltd")!.id;
const coh = await stats.cohorts(acmeId);
check("stats: retention groups people by first week and shows return in later weeks", coh.length >= 1 && coh[0].size === 10 && coh[0].retained.some((v) => v > 0), coh);
const again = await saveReport(acme, report([{ back: 1, users: codes(4), module: "approvals" }], 20, ["approvals", "cabs"]));
check("ingest: the same day sent again replaces it", (await stats.series(D, 3, acmeId)).at(-1)!.active === 4 && again === undefined);

// ---- pages draw with data
const cookie = `${auth.COOKIE}=${auth.makeSession()}`;
const get2 = async (path: string) => { const r = await fetch(base + path, { headers: { cookie }, redirect: "manual" }); return { status: r.status, text: (await r.text()).replace(/<!-- -->/g, "") }; };
const home = await get2("/");
check("page /: draws, with the companies, a health label and the modules", home.status === 200 && ["Acme Ltd", "Beta Co", "Gamma Inc", "dropping", "healthy", "quiet", "Cab Booking", "Needs attention"].every((s) => home.text.includes(s)), home.status);
check("page /: the unlabelled install is announced and its people are not in the totals", home.text.includes("1 install not yet labelled"));
const co = await get2(`/companies/${acmeId}`);
check("page /companies/[id]: draws with charts, features and retention", co.status === 200 && co.text.includes("Acme Ltd") && co.text.includes("<polyline") && co.text.includes("Approval System") && co.text.includes("Week 0"), co.status);
const ins = await get2("/installs");
check("page /installs: lists the installs with a form to attach a company", ins.status === 200 && ins.text.includes("or new company") && ins.text.includes("Stop"), ins.status);
check("page /companies/[bad id]: not found, not an error", (await get2("/companies/not-an-id")).status === 404 && (await get2(`/companies/${randomUUID()}`)).status === 404);
check("page /login: open to anyone", (await fetch(base + "/login")).status === 200);
check("without the cookie every page redirects to /login", (await Promise.all(["/", "/installs", `/companies/${acmeId}`].map((p) => fetch(base + p, { redirect: "manual" })))).every((r) => r.status === 307 && (r.headers.get("location") ?? "").endsWith("/login")));
check("a tampered cookie is not a sign-in", (await fetch(base + "/", { headers: { cookie: `${auth.COOKIE}=${auth.makeSession().replace(/.$/, "x")}` }, redirect: "manual" })).status === 307);

console.log(`\n${ok}/${ok + bad} owner checks passed`);
process.exit(bad ? 1 : 0);
