import Link from "next/link";
import { logout } from "@/app/actions";

export function Nav() {
  return (
    <header className="top">
      <b>App Hub · Owner</b>
      <nav><Link href="/">Overview</Link><Link href="/installs">Installs</Link><Link href="/digest">Weekly email</Link></nav>
      <form action={logout}><button>Sign out</button></form>
    </header>
  );
}
