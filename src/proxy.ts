import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { SESSION_COOKIE, verifySessionToken } from "@/lib/session";

export async function proxy(request: NextRequest) {
  const token = request.cookies.get(SESSION_COOKIE)?.value;
  const session = await verifySessionToken(token);

  if (!session) {
    const url = new URL("/login", request.url);
    return NextResponse.redirect(url);
  }
  // Les Sales (profils restreints) arrivent sur leurs listes à prospecter, pas sur « Suivi ».
  if (session.role === "RESTRICTED" && request.nextUrl.pathname === "/") return NextResponse.redirect(new URL("/listes", request.url));
  // Un compte qui ne prospecte pas n'a pas de page Prospecter : retour à sa journée.
  if (session.prospects === false && request.nextUrl.pathname.startsWith("/prospecter")) return NextResponse.redirect(new URL("/", request.url));
  return NextResponse.next();
}

// Sans session : flux d'agenda, extension et ChatGPT (clé personnelle), pixel de suivi, tâches planifiées et webhook Calendly (protégé par sa signature).
export const config = {
  matcher: [
    "/((?!_next/|api/calendar\\.ics|api/extension/|api/gpt/|api/t/|api/cron/|api/calendly/webhook|login|favicon\\.ico|logo-white\\.png|next\\.svg|vercel\\.svg|globe\\.svg|window\\.svg|file\\.svg).*)",
  ],
};
