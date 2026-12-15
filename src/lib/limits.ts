import { and, eq, gt, sql } from "drizzle-orm";
import { db } from "@/db";
import { rateHits } from "@/db/schema";

/** Writes a hit and says whether this one is over `max` in the last `windowSeconds`. Hit first, then count, so a burst cannot slip past. */
export async function overLimit(bucket: string, key: string, max: number, windowSeconds: number): Promise<boolean> {
  await db.insert(rateHits).values({ bucket, key });
  const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(rateHits)
    .where(and(eq(rateHits.bucket, bucket), eq(rateHits.key, key), gt(rateHits.at, sql`now() - make_interval(secs => ${windowSeconds})`)));
  if (Math.random() < 0.02) await db.delete(rateHits).where(sql`at < now() - interval '1 day'`).catch(() => undefined);
  return (r?.n ?? 0) > max;
}

/** Counts without writing: for sign-in, where only FAILURES are recorded. */
export async function hitsIn(bucket: string, key: string, windowSeconds: number): Promise<number> {
  const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(rateHits)
    .where(and(eq(rateHits.bucket, bucket), eq(rateHits.key, key), gt(rateHits.at, sql`now() - make_interval(secs => ${windowSeconds})`)));
  return r?.n ?? 0;
}
export const recordHit = (bucket: string, key: string) => db.insert(rateHits).values({ bucket, key });
