import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";

const isLocal = (url: string) => {
  try { return ["localhost", "127.0.0.1", "[::1]", "::1"].includes(new URL(url).hostname); } catch { return false; }
};
/** node-postgres lets ?sslmode=... override the ssl setting below (and "require" now means "verify"): drop it and decide here. */
const withoutSslMode = (url: string) => { try { const u = new URL(url); u.searchParams.delete("sslmode"); return u.toString(); } catch { return url; } };

const g = globalThis as unknown as { __ownerPool?: Pool };

function createDb() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  g.__ownerPool ??= new Pool({
    connectionString: withoutSslMode(url),
    max: Number(process.env.DB_POOL_MAX ?? 5),
    ssl: isLocal(url) ? undefined : { rejectUnauthorized: false },
    connectionTimeoutMillis: 10_000,
  });
  return drizzle(g.__ownerPool, { schema });
}

let instance: ReturnType<typeof createDb> | undefined;
/** The database, opened on first use (a build needs no database). */
export const db = new Proxy({} as ReturnType<typeof createDb>, {
  get: (_t, prop) => Reflect.get((instance ??= createDb()), prop),
});
