import { z } from "zod";

/**
 * The usage report an App Hub installation sends once a day (version 1). This file is the owner's copy of the contract; the installation's
 * copy is src/lib/usage in App Hub (rules.ts and report.ts). Keep them in step: change the version number when a field is added.
 * Strict on purpose: any field not listed here is refused, so an installation can never send something this dashboard did not ask for.
 */
export const REPORT_VERSION = 1;

const nat = z.number().int().min(0).max(1_000_000_000);
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((d) => !Number.isNaN(Date.parse(`${d}T00:00:00Z`)) && new Date(`${d}T00:00:00Z`).toISOString().startsWith(d), "not a calendar day");
const moduleKey = z.string().regex(/^[a-z][a-z0-9_-]{0,23}$/);
export const METRIC_SHAPE = /^[a-z][a-z_]{0,30}\.[a-z][a-z_]{0,30}$/;
/** [calls, errors, slow calls, active minutes] */
const stat = z.tuple([nat, nat, nat, nat]);

/** `product` is optional: App Hub (which never sent it) is the default; the ERP says "erp" so it files itself under the right product. */
export const registerSchema = z.strictObject({ v: z.literal(REPORT_VERSION), appVersion: z.string().max(64), product: z.enum(["apphub", "erp"]).optional() });

export const reportSchema = z.strictObject({
  v: z.literal(REPORT_VERSION),
  appVersion: z.string().max(64),
  modules: z.array(moduleKey).max(30),
  days: z.array(z.strictObject({
    day,
    registered: nat,
    newUsers: nat,
    logins: nat,
    failedLogins: nat,
    anonCalls: nat,
    users: z.array(z.strictObject({
      c: z.string().regex(/^[A-Za-z0-9_-]{4,40}$/),
      m: z.record(moduleKey, stat).refine((m) => Object.keys(m).length <= 30, "too many modules"),
    })).max(20_000),
    counts: z.record(z.string().regex(METRIC_SHAPE), nat).refine((m) => Object.keys(m).length <= 60, "too many counts"),
  })).min(1).max(31),
});
export type Report = z.infer<typeof reportSchema>;
