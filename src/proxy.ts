import { NextResponse, type NextRequest } from "next/server";
import { COOKIE, sessionValid } from "@/lib/owner-auth";

/**
 * The gate in front of the whole dashboard: without a valid owner sign-in cookie every page goes to /login. The only open doors are /login
 * and the two routes installations call (/api/v1/register and /api/v1/report), which check a signature themselves. Pages and actions
 * check the sign-in again for themselves (requireOwner): this is the first line, not the only one.
 */
export function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (pathname === "/login" || pathname.startsWith("/api/v1/")) return NextResponse.next();
  if (sessionValid(req.cookies.get(COOKIE)?.value)) return NextResponse.next();
  return NextResponse.redirect(new URL("/login", req.url));
}

export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"] };
