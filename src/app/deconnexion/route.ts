import { NextResponse } from "next/server";
import { SESSION_COOKIE } from "@/lib/session";

/** Compte supprimé, vu pendant le rendu d'une page (currentUser) : efface le cookie de session, que la page ne peut pas modifier. */
export function GET(request: Request) {
  const res = NextResponse.redirect(new URL("/login", request.url));
  res.cookies.delete(SESSION_COOKIE);
  return res;
}
