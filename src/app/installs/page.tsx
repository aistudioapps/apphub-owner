import { attachInstall, setStopped } from "@/app/actions";
import { Nav } from "@/components/Nav";
import { db } from "@/db";
import { companies } from "@/db/schema";
import { ago, moduleName, num } from "@/lib/format";
import { requireOwner } from "@/lib/owner-auth";
import { installRows, lastDay } from "@/lib/stats";

export const dynamic = "force-dynamic";

export default async function Installs() {
  await requireOwner();
  const D = await lastDay();
  const [list, cos] = await Promise.all([installRows(D), db.select({ id: companies.id, name: companies.name }).from(companies).orderBy(companies.name)]);
  return (
    <>
      <Nav />
      <main>
        <h1>Installs</h1>
        <p className="mut">Every installation registers itself on its first report. Attach each to a company so it counts in the totals. Unlabelled installs are listed first.</p>
        <div className="scroll"><table>
          <thead><tr><th>Install</th><th>Company</th><th>Version</th><th>Modules on</th><th className="num">Registered</th><th>First seen</th><th>Last report</th><th>Reporting</th></tr></thead>
          <tbody>{list.map((i) => (
            <tr key={i.id}>
              <td title={i.id}>{i.id.slice(0, 8)}</td>
              <td>
                <form action={attachInstall} className="inline"><input type="hidden" name="installId" value={i.id} />
                  <select name="companyId" defaultValue={i.companyId ?? ""}><option value="">(none)</option>{cos.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
                  <select name="product" defaultValue={i.product}><option value="apphub">App Hub</option><option value="erp">ERP</option></select>
                  <input name="newName" placeholder="or new company" maxLength={80} /><input name="label" defaultValue={i.label ?? ""} placeholder="Live / Test" maxLength={40} style={{ width: 90 }} />
                  <button className="btn ghost">Save</button></form>
              </td>
              <td>{i.appVersion ?? "–"}</td><td className="small">{i.modules.map(moduleName).join(", ") || "–"}</td><td className="num">{num(i.registered)}</td>
              <td>{ago(i.firstSeen)}</td><td>{ago(i.lastSeen)}</td>
              <td><form action={setStopped}><input type="hidden" name="installId" value={i.id} /><input type="hidden" name="stopped" value={i.stopped ? "0" : "1"} />
                <button className={i.stopped ? "btn" : "btn ghost"}>{i.stopped ? "Stopped: resume" : "Stop"}</button></form></td>
            </tr>))}
            {list.length === 0 && <tr><td colSpan={8} className="mut">No installation has reported yet. Set USAGE_REPORT_URL in a customer&apos;s hosting settings to this site&apos;s address.</td></tr>}</tbody>
        </table></div>
      </main>
    </>
  );
}
