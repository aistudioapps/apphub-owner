import { sendDigestNow } from "@/app/actions";
import { Nav } from "@/components/Nav";
import { SubmitButton } from "@/components/SubmitButton";
import { digestRecipient, lastSent, loadDigest } from "@/lib/digest-send";
import { mailConfigured } from "@/lib/mail";
import { requireOwner } from "@/lib/owner-auth";

export const dynamic = "force-dynamic";

const RESULT: Record<string, { ok: boolean; text: string }> = {
  sent: { ok: true, text: "Sent. It should be in your inbox in a minute (check spam the first time)." },
  failed: { ok: false, text: "The mail server refused it or could not be reached. Check SMTP_HOST, SMTP_PORT, SMTP_USER and SMTP_PASS; Vercel > Logs has the reason." },
  not_configured: { ok: false, text: "Email is not set up yet. Add SMTP_HOST, SMTP_USER, SMTP_PASS and SMTP_FROM in Vercel > Settings > Environment Variables, then redeploy." },
  no_recipient: { ok: false, text: "There is no address to send to. Set DIGEST_TO (or OWNER_EMAIL) in Vercel > Settings > Environment Variables." },
};

export default async function Digest({ searchParams }: { searchParams: Promise<{ r?: string }> }) {
  await requireOwner();
  const { r } = await searchParams;
  const [d, last] = await Promise.all([loadDigest(), lastSent()]);
  const to = digestRecipient();
  const ready = mailConfigured() && !!to;
  const cronOn = !!process.env.CRON_SECRET?.trim();
  const result = r ? RESULT[r] : undefined;
  return (
    <>
      <Nav />
      <main>
        <h1>Weekly email</h1>
        <p className="mut">Every Monday, about 09:00 IST, you get one email listing the companies that went quiet, dropped or are not being used, and the week in numbers. This is what it looks like with today&apos;s data.</p>
        <p className="card">
          <b>Email:</b> {ready ? <>set up, goes to <b>{to}</b></> : <span className="err">not set up yet. Add SMTP_HOST, SMTP_USER, SMTP_PASS and SMTP_FROM (and CRON_SECRET) in Vercel &gt; Settings &gt; Environment Variables.</span>}
          <br /><b>Last one sent:</b> {last ? last.toUTCString() : "none yet"}
          <br /><b>Monday schedule:</b> {cronOn ? "on: Vercel sends it every Monday" : <span className="err">CRON_SECRET is not set, so the Monday email will not go out by itself. The button below still works.</span>}
        </p>
        {result && <p className="card" role="status" style={{ borderColor: result.ok ? "var(--ok)" : "var(--bad)" }}>{result.text}</p>}
        <form action={sendDigestNow} style={{ margin: "14px 0" }}><SubmitButton busy="Sending…">Email me this now</SubmitButton></form>
        <h2>Subject: {d.subject}</h2>
        <iframe title="Preview of the weekly email" srcDoc={d.html} sandbox="" style={{ width: "100%", maxWidth: 620, height: 700, border: "1px solid var(--line)", borderRadius: 10, background: "#fff" }} />
      </main>
    </>
  );
}
