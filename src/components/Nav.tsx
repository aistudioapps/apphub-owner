"use client";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { logout } from "@/app/actions";

const I = (d: string) => <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg>;
const LINKS = [
  { href: "/", label: "Overview", icon: I("M3 12l9-8 9 8M5 10v10h5v-6h4v6h5V10") },
  { href: "/installs", label: "Installs", icon: I("M4 5h16v6H4zM4 13h16v6H4zM8 8h.01M8 16h.01") },
  { href: "/digest", label: "Weekly email", icon: I("M3 6h18v12H3zM3 7l9 7 9-7") },
];

const PRODUCT_TABS = [["", "All"], ["apphub", "App Hub"], ["erp", "ERP"]] as const;

export function Nav() {
  const path = usePathname();
  const q = useSearchParams();
  const cur = q.get("p") ?? "";
  const link = (p: string) => { const n = new URLSearchParams(q); if (p) n.set("p", p); else n.delete("p"); return `/?${n}`; };
  const [min, setMin] = useState(false);
  useEffect(() => setMin(localStorage.getItem("nav-min") === "1"), []);
  const toggle = () => setMin((m) => (localStorage.setItem("nav-min", m ? "0" : "1"), !m));
  return (
    <aside className={`side${min ? " min" : ""}`}>
      <div className="brand">
        <svg viewBox="0 0 32 32" width="28" height="28" aria-label="App Hub"><rect width="32" height="32" rx="8" fill="var(--acc)" /><g stroke="#fff" strokeWidth="1.8" fill="#fff"><path d="M16 16L16 7M16 16L24 20.5M16 16L8 20.5" fill="none" /><circle cx="16" cy="16" r="3" /><circle cx="16" cy="7" r="2" /><circle cx="24" cy="20.5" r="2" /><circle cx="8" cy="20.5" r="2" /></g></svg>
        <span className="lbl"><b>App Hub</b><small>Owner</small></span>
      </div>
      {path === "/" && (
        <div className="prod lbl" role="group" aria-label="Product">
          {PRODUCT_TABS.map(([k, l]) => <Link key={k} href={link(k)} aria-current={cur === k ? "true" : undefined}>{l}</Link>)}
        </div>
      )}
      <nav>
        {LINKS.map((l) => (
          <Link key={l.href} href={l.href} title={l.label} aria-current={(l.href === "/" ? path === "/" : path.startsWith(l.href)) ? "page" : undefined}>
            {l.icon}<span className="lbl">{l.label}</span>
          </Link>
        ))}
      </nav>
      <form action={logout}><button title="Sign out">{I("M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10")}<span className="lbl">Sign out</span></button></form>
      <button className="tog" onClick={toggle} aria-expanded={!min} title={min ? "Expand menu" : "Collapse menu"}>{I(min ? "M9 6l6 6-6 6" : "M15 6l-6 6 6 6")}<span className="lbl">Collapse</span></button>
    </aside>
  );
}
