import { unstable_cache } from "next/cache";
import { type Per, periodOf } from "@/lib/period";
import { companyRows, lastDay, moduleRows, outcomeRows, periodTotals, productRows, series, topPeople, totals } from "@/lib/stats";

const DAY = 86_400_000;

async function load(product: string | undefined, per: Per, at: string) {
  const D = await lastDay();
  const P = periodOf(per, at, D);
  // One series covers both charts (the chosen period and the last 60 days): one query instead of two.
  const start = Math.min(Date.parse(P.from), Date.parse(D) - 59 * DAY);
  const [companies, t, T, all, modules, outcomes, byProduct, people] = await Promise.all([
    companyRows(D, product), totals(product), periodTotals(P.from, P.to, product), series(D, Math.round((Date.parse(D) - start) / DAY) + 1, undefined, product),
    moduleRows(P.to, undefined, product, P.days), outcomeRows(D, undefined, product), productRows(P.from, P.to), topPeople(P.from, P.to, product, 100),
  ]);
  return { D, P, companies, t, T, daily: all.filter((d) => d.day >= P.from && d.day <= P.to), long: all.slice(-60), modules, outcomes, byProduct, people };
}

/**
 * Everything the Overview shows. Installations report once a day, so the answer is kept for 2 minutes per view; changing a label or
 * stopping an install clears it at once (updateTag("owner") in the actions). The page still checks the sign-in before calling this.
 */
const cached = unstable_cache(load, ["overview-v1"], { revalidate: 120, tags: ["owner"] });

export async function getOverview(product: string | undefined, per: Per, at: string) {
  const r = await cached(product, per, at);
  // The cache stores JSON, so dates come back as text.
  return { ...r, companies: r.companies.map((c) => ({ ...c, firstSeen: c.firstSeen ? new Date(c.firstSeen) : null, lastSeen: c.lastSeen ? new Date(c.lastSeen) : null })) };
}
