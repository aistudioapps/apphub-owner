import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { installDays, installOutcomeDays, installUserDays, installs } from "@/db/schema";
import type { Report } from "@/lib/contract";

const chunks = <T,>(a: T[], n: number) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));

/**
 * Stores one report. A day that is sent again REPLACES the earlier one (so a retry never counts twice), all in one transaction: either the
 * whole report is stored or none of it.
 */
export async function saveReport(installId: string, rep: Report): Promise<void> {
  await db.transaction(async (tx) => {
    for (const d of rep.days) {
      await tx.execute(sql`delete from install_user_days where install_id = ${installId} and day = ${d.day}::date`);
      await tx.execute(sql`delete from install_outcome_days where install_id = ${installId} and day = ${d.day}::date`);
      await tx.insert(installDays).values({
        installId, day: d.day, registered: d.registered, newUsers: d.newUsers, logins: d.logins, failedLogins: d.failedLogins, anonCalls: d.anonCalls,
      }).onConflictDoUpdate({
        target: [installDays.installId, installDays.day],
        set: { registered: d.registered, newUsers: d.newUsers, logins: d.logins, failedLogins: d.failedLogins, anonCalls: d.anonCalls },
      });
      const rows = d.users.flatMap((u) => Object.entries(u.m).map(([module, s]) => ({
        installId, day: d.day, code: u.c, module, calls: s[0], errors: s[1], slow: s[2], minutes: s[3],
      })));
      for (const part of chunks(rows, 2000)) await tx.insert(installUserDays).values(part);
      const outcomes = Object.entries(d.counts).map(([metric, n]) => ({ installId, day: d.day, metric, n }));
      if (outcomes.length) await tx.insert(installOutcomeDays).values(outcomes);
    }
    const last = rep.days.map((d) => d.day).sort().at(-1)!;
    await tx.update(installs).set({
      lastSeen: sql`now()`, appVersion: rep.appVersion, modules: rep.modules,
      lastReportDay: sql`greatest(coalesce(${installs.lastReportDay}, ${last}::date), ${last}::date)`,
    }).where(eq(installs.id, installId));
  });
}
