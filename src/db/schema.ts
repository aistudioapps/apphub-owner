import { bigserial, boolean, date, index, integer, pgTable, primaryKey, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

/**
 * The owner's database. Holds ONLY what App Hub installations report (anonymous counts and per-person codes) and the labels the owner
 * attaches. No customer name, email or business data is ever stored here; a company is just a name the owner typed.
 */

/** A customer, as the owner names it. Created by the owner when labelling an install. */
export const companies = pgTable("companies", {
  id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull().unique(),
  note: text("note"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** One App Hub installation (one deployment). Registers itself on its first report; the owner then attaches a company. */
export const installs = pgTable(
  "installs",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    companyId: uuid("company_id").references(() => companies.id, { onDelete: "set null" }),
    /** What the owner calls this copy when a company has more than one (Live, Test). */
    label: text("label"),
    /** Which product this installation is a copy of ("apphub" or "erp"). Set by the owner on the Installs page. */
    product: text("product").notNull().default("apphub"),
    appVersion: text("app_version"),
    modules: text("modules").array().notNull().default(sql`'{}'::text[]`),
    firstSeen: timestamp("first_seen", { withTimezone: true }).notNull().defaultNow(),
    lastSeen: timestamp("last_seen", { withTimezone: true }),
    lastReportDay: date("last_report_day", { mode: "string" }),
    /** The owner has switched this installation's reporting off: it answers 410 and the copy stops counting. */
    stopped: boolean("stopped").notNull().default(false),
  },
  (t) => [index("installs_company_idx").on(t.companyId)],
);

/** The whole-site numbers of one installation for one day (UTC). */
export const installDays = pgTable(
  "install_days",
  {
    installId: uuid("install_id").notNull().references(() => installs.id, { onDelete: "cascade" }),
    day: date("day", { mode: "string" }).notNull(),
    registered: integer("registered").notNull().default(0),
    newUsers: integer("new_users").notNull().default(0),
    logins: integer("logins").notNull().default(0),
    failedLogins: integer("failed_logins").notNull().default(0),
    anonCalls: integer("anon_calls").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.installId, t.day] })],
);

/** One anonymous person's use of one module on one day. `code` means nothing outside its own installation. */
export const installUserDays = pgTable(
  "install_user_days",
  {
    installId: uuid("install_id").notNull().references(() => installs.id, { onDelete: "cascade" }),
    day: date("day", { mode: "string" }).notNull(),
    code: text("code").notNull(),
    module: text("module").notNull(),
    calls: integer("calls").notNull().default(0),
    errors: integer("errors").notNull().default(0),
    slow: integer("slow").notNull().default(0),
    minutes: integer("minutes").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.installId, t.day, t.code, t.module] }), index("install_user_days_code_idx").on(t.installId, t.code, t.day)],
);

/** Things that happened on a day: sign-outs, requests decided, rides completed. */
export const installOutcomeDays = pgTable(
  "install_outcome_days",
  {
    installId: uuid("install_id").notNull().references(() => installs.id, { onDelete: "cascade" }),
    day: date("day", { mode: "string" }).notNull(),
    metric: text("metric").notNull(),
    n: integer("n").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.installId, t.day, t.metric] })],
);

/** Hits on the public sign-up route and failed owner sign-ins, for rate limits across serverless instances. `key` is a keyed hash, never an address. */
export const rateHits = pgTable(
  "rate_hits",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    bucket: text("bucket").notNull(),
    key: text("key").notNull(),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("rate_hits_lookup_idx").on(t.bucket, t.key, t.at)],
);

/** Small facts the owner login needs to remember (the last one-time code used, so a code cannot be used twice). */
export const ownerState = pgTable("owner_state", { key: text("key").primaryKey(), value: text("value").notNull() });
