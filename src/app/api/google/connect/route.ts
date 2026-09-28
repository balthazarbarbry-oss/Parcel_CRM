import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { buildAuthUrl, isGoogleConfigured } from "@/lib/google";
import type { GoogleAccountPurpose } from "@/generated/prisma";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const origin = url.origin;
  const purpose: GoogleAccountPurpose = url.searchParams.get("purpose") === "mail" ? "MAIL" : "CALENDAR";
  if (!isGoogleConfigured(purpose)) return NextResponse.redirect(`${origin}/calendar?google=missing&purpose=${purpose.toLowerCase()}`);

  const state = `${randomBytes(16).toString("hex")}.${purpose}`;
  const res = NextResponse.redirect(buildAuthUrl(state, purpose));
  res.cookies.set("g_oauth_state", state, { httpOnly: true, sameSite: "lax", maxAge: 600, path: "/" });
  return res;
}
