/**
 * Tests of the owner dashboard: the sign-in pieces (one-time codes, password hash, session cookie), storing reports, the statistics
 * (active people, health, modules, retention) on seeded data, that every page draws with data in it, and the weekly email (what goes in it, that it
 * reaches a mail server, that it is never sent twice by accident, that only the scheduler can ask for it).
 *
 * It WRITES to the database in DATABASE_URL (it empties the installs tables first), so use a scratch one on this machine:
 *   OWNER_TEST_CONFIRM=yes DATABASE_URL=postgres://postgres@127.0.0.1:5432/owner_scratch  (+ the usual secrets)  npm test
 * The dashboard must be running against the same database for the page checks: OWNER_TEST_URL (default http://127.0.0.1:3100), started with the
 * same CRON_SECRET, OWNER_EMAIL (or DIGEST_TO) and SMTP_HOST=127.0.0.1 SMTP_PORT=<OWNER_TEST_SMTP_PORT, default 2525>: this test runs a small
 * mail server of its own on that port and reads what the dashboard sends to it.
 */
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { createServer } from "node:net";

const dbUrl = process.env.DATABASE_URL ?? "";
const local = (() => { try { return ["127.0.0.1", "localhost", "::1", "[::1]"].includes(new URL(dbUrl).hostname); } catch { return false; } })();
if (process.env.OWNER_TEST_CONFIRM !== "yes" || !local) { console.error("Refusing: set OWNER_TEST_CONFIRM=yes and point DATABASE_URL at a scratch database on this machine."); process.exit(2); }
for (const k of ["INSTALL_SECRET_KEY", "SESSION_SECRET", "CRON_SECRET"]) if (!process.env[k]) { console.error(`${k} must be set`); process.exit(2); }
const wantTo = (process.env.DIGEST_TO ?? "").trim() || (process.env.OWNER_EMAIL ?? "").trim();
if (!wantTo) { console.error("OWNER_EMAIL (or DIGEST_TO) must be set"); process.exit(2); }
const base = process.env.OWNER_TEST_URL ?? "http://127.0.0.1:3100";
const smtpPort = Number(process.env.OWNER_TEST_SMTP_PORT ?? 2525);

const { sql } = await import("drizzle-orm");
const { db } = await import("../src/db");
const auth = await import("../src/lib/owner-auth");
const { saveReport } = await import("../src/lib/ingest");
const { reportSchema } = await import("../src/lib/contract");
const stats = await import("../src/lib/stats");
const keys = await import("../src/lib/keys");
const dg = await import("../src/lib/digest");
const send = await import("../src/lib/digest-send");
const mail = await import("../src/lib/mail");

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

// ---- the weekly email
type Mail = { from: string; to: string[]; data: string };
const mails: Mail[] = [];
// A small mail server of our own: it accepts a message and keeps it, so we can read what the dashboard sends.
const smtp = createServer((sock) => {
  let buf = "", inData = false, cur: Mail = { from: "", to: [], data: "" };
  sock.write("220 stub ESMTP\r\n");
  sock.on("data", (chunk) => {
    buf += chunk.toString("latin1");
    for (;;) {
      if (inData) {
        const end = buf.indexOf("\r\n.\r\n");
        if (end < 0) return;
        cur.data = buf.slice(0, end); buf = buf.slice(end + 5); inData = false; mails.push(cur); cur = { from: "", to: [], data: "" };
        sock.write("250 OK queued\r\n"); continue;
      }
      const nl = buf.indexOf("\r\n");
      if (nl < 0) return;
      const line = buf.slice(0, nl); buf = buf.slice(nl + 2);
      const cmd = line.slice(0, 4).toUpperCase();
      if (cmd === "EHLO" || cmd === "HELO") sock.write("250-stub\r\n250 8BITMIME\r\n");
      else if (cmd === "MAIL") { cur.from = line; sock.write("250 OK\r\n"); }
      else if (cmd === "RCPT") { cur.to.push(line); sock.write("250 OK\r\n"); }
      else if (cmd === "DATA") { inData = true; sock.write("354 go\r\n"); }
      else if (cmd === "QUIT") { sock.write("221 bye\r\n"); sock.end(); }
      else sock.write("250 OK\r\n");
    }
  });
});
await new Promise<void>((resolve) => smtp.listen(smtpPort, "127.0.0.1", resolve));
/** A received message as plain text: headers unfolded, quoted-printable undone. */
const readMail = (m: Mail) => {
  const [head, ...rest] = m.data.split("\r\n\r\n");
  const subject = /^Subject: (.*)$/im.exec(head.replace(/\r\n[ \t]+/g, " "))?.[1] ?? "";
  const body = rest.join("\r\n\r\n").replace(/=\r\n/g, "").replace(/=([0-9A-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
  return { subject, body, to: m.to.join(" "), from: m.from };
};
const clearSent = () => db.execute(sql`delete from owner_state where key = 'digest_last_sent'`);
const mailEnv = { SMTP_HOST: "127.0.0.1", SMTP_PORT: String(smtpPort), SMTP_FROM: "dashboard@example.test" };
const putEnv = (e: Record<string, string | undefined>) => { for (const [k, v] of Object.entries(e)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } };
const keepEnv = { SMTP_HOST: process.env.SMTP_HOST, SMTP_PORT: process.env.SMTP_PORT, SMTP_FROM: process.env.SMTP_FROM, SMTP_USER: process.env.SMTP_USER };

// what goes in it
const NOW = Date.now();
const d1 = dg.buildDigest({ D, companies: rowsC, unlabelled: tot.unlabelled, stopped: tot.stopped, url: "https://owner.example.test", now: NOW });
check("digest: the companies that need a look, worst first, each with a plain reason (Beta is fine and not listed)",
  d1.attention.map((a) => `${a.name}:${a.kind}`).join() === "Gamma Inc:quiet,Acme Ltd:dropping" && d1.attention[0].reason === "No report for 10 days." && d1.attention[1].reason === "Active people fell from 10 to 4 this week.", d1.attention);
check("digest: subject counts them and names the first two", d1.subject === "Back Office weekly: 2 need attention (Gamma Inc, Acme Ltd)", d1.subject);
check("digest: the week in numbers (9 active against 17 last week: -47%; 33 registered; 2 of 3 companies active)",
  d1.summary.wau === 9 && d1.summary.wauPrev === 17 && d1.summary.registered === 33 && d1.summary.activeCompanies === 2 && dg.change(9, 17) === "-47% on last week" && d1.text.includes("Active people this week: 9 (-47% on last week)") && d1.text.includes("Companies active this week: 2 of 3"), d1.summary);
check("digest: both versions name the attention, the unlabelled install and the dashboard link; the text one says so in plain words",
  d1.html.includes("Gamma Inc") && d1.html.includes("Acme Ltd") && d1.html.includes("https://owner.example.test") && d1.text.includes("NEEDS ATTENTION (2)") && d1.text.includes("- Gamma Inc [Quiet]: No report for 10 days.") && d1.text.includes("1 install is not labelled yet") && d1.html.includes("1 install is not labelled yet") && d1.text.includes("Open the dashboard: https://owner.example.test"));
check("digest: a company name cannot inject markup into the email",
  (() => { const evil = dg.buildDigest({ D, companies: [{ ...get("Gamma Inc"), name: "Evil <script>alert(1)</script> & Co" }], unlabelled: 0, stopped: 0, now: NOW }); return evil.html.includes("Evil &lt;script&gt;alert(1)&lt;/script&gt; &amp; Co") && !evil.html.includes("<script>"); })());
const calm = dg.buildDigest({ D, companies: [get("Beta Co")], unlabelled: 0, stopped: 0, now: NOW });
check("digest: nothing wrong: all healthy, no list, no housekeeping, no link when there is no address", calm.subject === "Back Office weekly: all healthy" && calm.attention.length === 0 && calm.html.includes("Nothing needs attention") && !calm.html.includes("not labelled") && !calm.html.includes("Open the dashboard") && !calm.text.includes("Open the dashboard"));
check("digest: no company labelled yet says so", dg.buildDigest({ D, companies: [], unlabelled: 2, stopped: 0, now: NOW }).subject === "Back Office weekly: no labelled companies yet");
const row = (over: Partial<(typeof rowsC)[number]>) => ({ ...get("Beta Co"), ...over });
check("digest: a company that never reported is flagged only after 3 days; a new one is not",
  dg.attentionOf([row({ name: "Fresh", health: "waiting", lastSeen: null, firstSeen: new Date(NOW - 86_400_000) })], NOW).length === 0
  && dg.attentionOf([row({ name: "Old", health: "waiting", lastSeen: null, firstSeen: new Date(NOW - 5 * 86_400_000) })], NOW)[0]?.reason === "Registered 5 days ago but has never reported."
  && dg.attentionOf([row({ name: "Newish", health: "new" })], NOW).length === 0);
const many = dg.buildDigest({ D, companies: ["A", "B", "C", "D"].map((n) => row({ name: n, health: "unused", wau: 0 })), unlabelled: 0, stopped: 0, now: NOW });
const one = dg.buildDigest({ D, companies: [row({ name: "Solo", health: "unused", wau: 0 })], unlabelled: 0, stopped: 1, now: NOW });
check("digest: with many the subject names two and counts the rest; with one the grammar follows", many.subject === "Back Office weekly: 4 need attention (A, B +2 more)" && one.subject === "Back Office weekly: 1 needs attention (Solo)" && one.html.includes("1 company needs attention") && one.text.includes("1 install has reporting switched off."), [many.subject, one.subject]);
check("digest: the dashboard link only ever points at http(s)", (() => { const was = { u: process.env.OWNER_URL, v: process.env.VERCEL_PROJECT_PRODUCTION_URL }; process.env.OWNER_URL = "javascript:alert(1)"; delete process.env.VERCEL_PROJECT_PRODUCTION_URL; const bad = send.dashboardUrl(); process.env.OWNER_URL = "https://owner.example.test/x?y=1"; const good = send.dashboardUrl(); putEnv({ OWNER_URL: was.u, VERCEL_PROJECT_PRODUCTION_URL: was.v }); return bad === null && good === "https://owner.example.test"; })());

// reaching a mail server
putEnv({ SMTP_HOST: undefined, SMTP_FROM: undefined, SMTP_USER: undefined });
check("mail: with no mail server set nothing is sent and the caller is told", !mail.mailConfigured() && (await mail.sendOwnerMail("a@example.test", "s", "<p>x</p>", "x")) === "not_configured");
putEnv({ SMTP_HOST: "127.0.0.1", SMTP_PORT: "1", SMTP_FROM: "dashboard@example.test" });
check("mail: a mail server that cannot be reached is reported as failed, not thrown", (await mail.sendOwnerMail("a@example.test", "s", "<p>x</p>", "x")) === "failed");
await clearSent();
check("mail: a failed send is not remembered (the next run tries again)", (await send.sendWeeklyDigest()).status === "failed" && (await send.lastSent()) === null);

// sending it
putEnv(mailEnv);
await clearSent(); mails.length = 0;
const dry = await send.sendWeeklyDigest({ dry: true });
check("send: a dry run builds it and sends nothing", dry.status === "dry" && mails.length === 0 && (await send.lastSent()) === null && dry.digest.attention.length === 2);
const first = await send.sendWeeklyDigest();
const m1 = mails[0] ? readMail(mails[0]) : null;
check("send: it reaches the mail server once, to the owner, with the subject and the companies in it",
  first.status === "sent" && mails.length === 1 && !!m1 && m1.to.includes(wantTo) && m1.from.includes("dashboard@example.test") && m1.subject === d1.subject && m1.body.includes("Gamma Inc") && m1.body.includes("No report for 10 days.") && m1.body.includes("Active people fell from 10 to 4 this week."), m1);
check("send: the time is remembered", Math.abs(((await send.lastSent())?.getTime() ?? 0) - Date.now()) < 60_000);
check("send: asked again within 5 days (a retry, a double fire) it sends nothing", (await send.sendWeeklyDigest()).status === "too_soon" && mails.length === 1);
check("send: when the owner asks by hand it goes anyway", (await send.sendWeeklyDigest({ force: true })).status === "sent" && mails.length === 2);
check("send: a week later the scheduled one goes again", (await send.sendWeeklyDigest({ now: Date.now() + 6 * 86_400_000 })).status === "sent" && mails.length === 3);
await clearSent();
const savedTo = { DIGEST_TO: process.env.DIGEST_TO, OWNER_EMAIL: process.env.OWNER_EMAIL };
putEnv({ DIGEST_TO: "", OWNER_EMAIL: "" });
check("send: with no address to send to it says so and sends nothing", (await send.sendWeeklyDigest()).status === "no_recipient" && mails.length === 3);
putEnv({ DIGEST_TO: "someone.else@example.test", OWNER_EMAIL: savedTo.OWNER_EMAIL });
await send.sendWeeklyDigest({ force: true });
check("send: DIGEST_TO overrides the owner's sign-in address", mails.length === 4 && readMail(mails[3]).to.includes("someone.else@example.test") && !readMail(mails[3]).to.includes(String(savedTo.OWNER_EMAIL)));
putEnv(savedTo);
putEnv(keepEnv); // the in-process checks are done: the rest talk to the running dashboard, which has its own settings

// the scheduler's door (vercel.json -> /api/cron/weekly-digest), against the running dashboard
await clearSent(); mails.length = 0;
const cron = (qs = "", secret: string | null = process.env.CRON_SECRET!) => fetch(`${base}/api/cron/weekly-digest${qs}`, { headers: secret === null ? {} : { authorization: `Bearer ${secret}` }, redirect: "manual" });
const noAuth = await cron("", null), wrongAuth = await cron("", "not-the-secret"), emptyAuth = await cron("", "");
check("cron: no secret, a wrong one or an empty one is refused with 401 (not sent to the sign-in page), and nothing is sent", noAuth.status === 401 && wrongAuth.status === 401 && emptyAuth.status === 401 && mails.length === 0, [noAuth.status, wrongAuth.status, emptyAuth.status]);
const dryRes = await cron("?dry=1"); const dryBody = await dryRes.text();
check("cron: ?dry=1 builds it and sends nothing; the answer is counts and the subject, never the email", dryRes.status === 200 && mails.length === 0 && JSON.parse(dryBody).status === "dry" && JSON.parse(dryBody).needAttention === 2 && JSON.parse(dryBody).companies === 3 && !dryBody.includes("<table"), dryBody);
const sentRes = await cron(""); const sentBody = await sentRes.json();
check("cron: with the secret it sends the email to the owner", sentRes.status === 200 && sentBody.status === "sent" && mails.length === 1 && readMail(mails[0]).to.includes(wantTo) && readMail(mails[0]).body.includes("Gamma Inc"), [sentRes.status, sentBody, mails.length]);
const soonRes = await cron(""); const soonBody = await soonRes.json();
check("cron: called again straight away it does nothing (still answers 200, so it is not logged as a failure)", soonRes.status === 200 && soonBody.status === "too_soon" && mails.length === 1, soonBody);
check("cron: ?force=1 sends again", (await cron("?force=1")).status === 200 && mails.length === 2);
check("the schedule: vercel.json calls a route that exists, weekly", (() => {
  const v = JSON.parse(readFileSync("vercel.json", "utf8")) as { crons: { path: string; schedule: string }[] };
  const c = v.crons.find((x) => x.path === "/api/cron/weekly-digest");
  return !!c && /^\S+ \S+ \S+ \S+ [0-7]$/.test(c.schedule) && existsSync("src/app/api/cron/weekly-digest/route.ts");
})());

// the page
const dp = await get2("/digest");
check("page /digest: shows the email as it would go out, who gets it, when the last one went, and the send button",
  dp.status === 200 && ["Weekly email", "Gamma Inc", "Email me this now", "Last one sent:", wantTo].every((s) => dp.text.includes(s)) && /srcdoc=/i.test(dp.text) && !dp.text.includes("none yet") && dp.text.includes("Vercel sends it every Monday") && !dp.text.includes("CRON_SECRET is not set"), dp.status);
check("page /digest: the result of the button is shown, an unknown one is ignored",
  (await get2("/digest?r=sent")).text.includes("Sent. It should be in your inbox") && (await get2("/digest?r=not_configured")).text.includes("Email is not set up yet") && (await get2("/digest?r=failed")).text.includes("could not be reached") && (await get2("/digest?r=zzz")).status === 200 && !(await get2("/digest?r=zzz")).text.includes("Sent. It should"));
check("page /digest: needs the sign-in like every other page", await (async () => { const r = await fetch(`${base}/digest`, { redirect: "manual" }); return r.status === 307 && (r.headers.get("location") ?? "").endsWith("/login"); })());
check("the menu links to it", (await get2("/")).text.includes('href="/digest"'));
await new Promise<void>((resolve) => smtp.close(() => resolve()));

console.log(`\n${ok}/${ok + bad} owner checks passed`);
process.exit(bad ? 1 : 0);
