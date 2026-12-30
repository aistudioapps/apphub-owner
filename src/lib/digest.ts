import type { CompanyRow } from "@/lib/stats";

/**
 * The weekly email to the owner: which companies need a look (quiet, dropping, not used, never reported), and the week in numbers.
 * Pure: it is handed the numbers the dashboard already computes (stats.companyRows) and returns the subject, an HTML body and a plain-text
 * body, so it can be tested without a database or a mail server. It holds only what the dashboard shows: company names the owner typed and counts.
 */
const DAY = 86_400_000;
const nf = (v: number) => v.toLocaleString("en-IN");
export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

export type AttentionKind = "quiet" | "dropping" | "unused" | "waiting";
export type Attention = { id: string; name: string; kind: AttentionKind; reason: string };
const ORDER: Record<AttentionKind, number> = { quiet: 0, dropping: 1, unused: 2, waiting: 3 };
const LABEL: Record<AttentionKind, string> = { quiet: "Quiet", dropping: "Dropping", unused: "Not in use", waiting: "Never reported" };
const COLOUR: Record<AttentionKind, string> = { quiet: "#b42318", dropping: "#b54708", unused: "#b54708", waiting: "#475467" };

/** The companies that need a look, worst first, each with a plain reason. A new install is not flagged for not having reported yet; a labelled one silent for 3+ days is. */
export function attentionOf(companies: CompanyRow[], now = Date.now()): Attention[] {
  const out: Attention[] = [];
  for (const c of companies) {
    const base = { id: c.id, name: c.name };
    if (c.health === "quiet" && c.lastSeen) out.push({ ...base, kind: "quiet", reason: `No report for ${Math.floor((now - c.lastSeen.getTime()) / DAY)} days.` });
    else if (c.health === "dropping") out.push({ ...base, kind: "dropping", reason: `Active people fell from ${c.wauPrev} to ${c.wau} this week.` });
    else if (c.health === "unused") out.push({ ...base, kind: "unused", reason: "Reporting, but nobody was active in the last 7 days." });
    else if (c.health === "waiting" && c.firstSeen && now - c.firstSeen.getTime() > 3 * DAY) out.push({ ...base, kind: "waiting", reason: `Registered ${Math.floor((now - c.firstSeen.getTime()) / DAY)} days ago but has never reported.` });
  }
  return out.sort((a, b) => ORDER[a.kind] - ORDER[b.kind] || a.name.localeCompare(b.name));
}

export type Summary = {
  companies: number; registered: number; wau: number; wauPrev: number; activeCompanies: number;
  logins7: number; calls7: number; errors7: number; newCompanies: string[];
};
export function summarize(companies: CompanyRow[]): Summary {
  const sum = (f: (c: CompanyRow) => number) => companies.reduce((a, c) => a + f(c), 0);
  return {
    companies: companies.length, registered: sum((c) => c.registered), wau: sum((c) => c.wau), wauPrev: sum((c) => c.wauPrev),
    activeCompanies: companies.filter((c) => c.wau > 0).length, logins7: sum((c) => c.logins7), calls7: sum((c) => c.calls7), errors7: sum((c) => c.errors7),
    newCompanies: companies.filter((c) => c.health === "new").map((c) => c.name),
  };
}
/** "+12% on last week", "-40% on last week", or why there is nothing to compare. */
export function change(now: number, before: number): string {
  if (before === 0) return now === 0 ? "no one yet" : "nothing to compare with last week";
  const p = Math.round(((now - before) / before) * 100);
  return `${p >= 0 ? "+" : ""}${p}% on last week`;
}
export const dayLabel = (D: string) => new Date(`${D}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

export type DigestInput = { D: string; companies: CompanyRow[]; unlabelled: number; stopped: number; url?: string | null; now?: number };
export type Digest = { subject: string; html: string; text: string; attention: Attention[]; summary: Summary };

export function buildDigest({ D, companies, unlabelled, stopped, url, now = Date.now() }: DigestInput): Digest {
  const attention = attentionOf(companies, now);
  const s = summarize(companies);
  const errRate = s.calls7 > 0 ? `${Math.round((s.errors7 / s.calls7) * 100)}% errors` : "no calls";

  const names = attention.slice(0, 2).map((a) => a.name).join(", ") + (attention.length > 2 ? ` +${attention.length - 2} more` : "");
  const subject = companies.length === 0 ? "Back Office weekly: no labelled companies yet"
    : attention.length === 0 ? "Back Office weekly: all healthy"
    : `Back Office weekly: ${attention.length} ${plural(attention.length, "needs", "need")} attention (${names})`;

  const facts: [string, string][] = [
    ["Companies", nf(s.companies)],
    ["Registered people", nf(s.registered)],
    ["Active people this week", `${nf(s.wau)} (${change(s.wau, s.wauPrev)})`],
    ["Companies active this week", `${s.activeCompanies} of ${s.companies}`],
    ["Sign-ins, last 7 days", nf(s.logins7)],
    ["Calls, last 7 days", `${nf(s.calls7)} (${errRate})`],
  ];
  const housekeeping: string[] = [];
  if (unlabelled > 0) housekeeping.push(`${unlabelled} ${plural(unlabelled, "install is", "installs are")} not labelled yet, so left out of every number above. Label ${plural(unlabelled, "it", "them")} on the Installs page.`);
  if (stopped > 0) housekeeping.push(`${stopped} ${plural(stopped, "install has", "installs have")} reporting switched off.`);

  // ---- plain text
  const t: string[] = [`Back Office weekly: week ending ${dayLabel(D)} (UTC)`, ""];
  if (companies.length === 0) t.push("No company is labelled yet. Attach each install to a company on the Installs page.");
  else if (attention.length === 0) t.push("Nothing needs attention: every labelled company is reporting and in use.");
  else { t.push(`NEEDS ATTENTION (${attention.length})`); for (const a of attention) t.push(`- ${a.name} [${LABEL[a.kind]}]: ${a.reason}`); }
  t.push("", "THE WEEK", ...facts.map(([k, v]) => `${k}: ${v}`));
  if (s.newCompanies.length) t.push("", `New this week: ${s.newCompanies.join(", ")}`);
  if (housekeeping.length) t.push("", ...housekeeping);
  if (url) t.push("", `Open the dashboard: ${url}`);
  t.push("", "Counts only: no names, emails or business data from any customer are in this email.");

  // ---- html (inline styles and tables: it has to survive mail apps)
  const box = (bg: string, inner: string) => `<div style="background:${bg};border-radius:8px;padding:12px 14px;margin:0 0 18px">${inner}</div>`;
  let banner: string;
  if (companies.length === 0) banner = box("#eef4ff", `<b>No company is labelled yet.</b><br>Attach each install to a company on the Installs page so it counts.`);
  else if (attention.length === 0) banner = box("#ecfdf3", `<b style="color:#067647">Nothing needs attention.</b><br>Every labelled company is reporting and in use.`);
  else banner = box("#fef3f2", `<b style="color:#b42318">${attention.length} ${plural(attention.length, "company needs", "companies need")} attention</b>` + attention.map((a) =>
    `<div style="margin-top:10px"><b>${esc(a.name)}</b> <span style="font-size:12px;color:${COLOUR[a.kind]};border:1px solid ${COLOUR[a.kind]};border-radius:99px;padding:1px 8px;white-space:nowrap">${LABEL[a.kind]}</span><br><span style="color:#475467">${esc(a.reason)}</span></div>`).join(""));
  const rows = facts.map(([k, v]) => `<tr><td style="padding:6px 0;color:#475467">${esc(k)}</td><td style="padding:6px 0;text-align:right"><b>${esc(v)}</b></td></tr>`).join("");
  const html = `<!doctype html><html><body style="margin:0;background:#f4f5f7;font-family:Arial,Helvetica,sans-serif;color:#1c2330;font-size:14px;line-height:1.45">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f5f7"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;background:#ffffff;border-radius:10px"><tr><td style="padding:22px 24px">
<div style="font-size:20px;font-weight:bold">Back Office weekly</div>
<div style="color:#667085;margin:2px 0 18px">Week ending ${esc(dayLabel(D))} (UTC)</div>
${banner}
<div style="font-weight:bold;margin:0 0 4px">The week</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid #eaecf0;margin:0 0 18px">${rows}</table>
${s.newCompanies.length ? `<p style="margin:0 0 14px"><b>New this week:</b> ${s.newCompanies.map(esc).join(", ")}</p>` : ""}
${housekeeping.map((h) => `<p style="margin:0 0 10px;color:#475467">${esc(h)}</p>`).join("")}
${url ? `<p style="margin:18px 0 0"><a href="${esc(url)}" style="background:#175cd3;color:#ffffff;text-decoration:none;padding:9px 16px;border-radius:7px;display:inline-block">Open the dashboard</a></p>` : ""}
<p style="margin:22px 0 0;color:#98a2b3;font-size:12px">Counts only: no names, emails or business data from any customer are in this email.</p>
</td></tr></table></td></tr></table></body></html>`;

  return { subject, html, text: t.join("\n"), attention, summary: s };
}
