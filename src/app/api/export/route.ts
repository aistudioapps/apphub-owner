import { moduleRows, lastDay } from "@/lib/stats";
import { moduleName } from "@/lib/format";
import { periodOf, readQuery } from "@/lib/period";
import { requireOwner } from "@/lib/owner-auth";

export const dynamic = "force-dynamic";

const cell = (v: string | number | null) => {
  let s = String(v ?? "");
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // a spreadsheet must not run a module name as a formula
  return `"${s.replace(/"/g, '""')}"`;
};

/** The "Every module" table of the chosen period as a CSV file (opens in Excel). Behind the owner sign-in like every page. */
export async function GET(req: Request) {
  await requireOwner();
  const q = Object.fromEntries(new URL(req.url).searchParams);
  const D = await lastDay();
  const { product, per, at } = readQuery(q, D);
  const p = periodOf(per, at, D);
  const list = await moduleRows(p.to, undefined, product, p.days);
  const head = ["Module", "Companies with it on", "Companies using it", "People", "Calls", "Errors", "Slow", "Active minutes", "Last used"];
  const body = list.map((m) => [moduleName(m.module), m.enabledCompanies, m.activeCompanies, m.users30, m.calls30, m.errors30, m.slow30, m.minutes30, m.last ?? ""]);
  const csv = [head, ...body].map((r) => r.map(cell).join(",")).join("\r\n");
  return new Response(`\uFEFF${csv}`, { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="usage-${p.from}-to-${p.to}.csv"`, "cache-control": "no-store" } });
}
