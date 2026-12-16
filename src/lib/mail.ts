import nodemailer from "nodemailer";

/**
 * Email out of the owner dashboard (only the weekly digest, only to the owner). The mail server comes from the hosting settings, with the
 * same names App Hub uses: SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_FROM. Without SMTP_HOST (and a sender) nothing is sent and the
 * caller is told. A message that fails to send is logged without its contents and reported, never thrown.
 */
export type MailResult = "sent" | "failed" | "not_configured";

export function smtpSettings(): { host: string; port: number; user?: string; pass: string; from: string } | null {
  const host = process.env.SMTP_HOST?.trim();
  const user = process.env.SMTP_USER?.trim() || undefined;
  const from = process.env.SMTP_FROM?.trim() || user;
  if (!host || !from) return null;
  return { host, port: Number(process.env.SMTP_PORT) || 587, user, pass: process.env.SMTP_PASS ?? "", from };
}
export const mailConfigured = () => smtpSettings() !== null;

export async function sendOwnerMail(to: string, subject: string, html: string, text: string): Promise<MailResult> {
  const s = smtpSettings();
  if (!s) return "not_configured";
  // One connection per message: the digest goes out once a week, and a serverless function keeps nothing between calls anyway.
  const transport = nodemailer.createTransport({
    host: s.host, port: s.port, secure: s.port === 465, auth: s.user ? { user: s.user, pass: s.pass } : undefined,
    // Without these a mail server that accepts the connection and then says nothing would hold the function until the host kills it.
    connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 20_000,
  });
  try {
    await transport.sendMail({ from: s.from, to, subject, html, text });
    return "sent";
  } catch (e) {
    console.error("[digest] could not send email:", e instanceof Error ? e.message : "unknown error");
    return "failed";
  } finally {
    transport.close();
  }
}
