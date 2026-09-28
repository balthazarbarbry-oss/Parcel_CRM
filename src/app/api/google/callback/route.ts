import { NextResponse } from "next/server";
import { connectWithCode } from "@/lib/google";
import { currentUser } from "@/lib/currentUser";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const back = (query: string) => {
    const res = NextResponse.redirect(`${url.origin}/calendar?${query}`);
    res.cookies.delete("g_oauth_state");
    return res;
  };

  const error = url.searchParams.get("error");
  if (error) return back(`google=error&msg=${encodeURIComponent(error)}`);

  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const cookie = request.headers.get("cookie")?.match(/g_oauth_state=([^;]+)/)?.[1];
  if (!code || !state || !cookie || state !== cookie) return back("google=error&msg=" + encodeURIComponent("état OAuth invalide"));

  const purpose = state.endsWith(".MAIL") ? "MAIL" : "CALENDAR";

  const user = await currentUser();
  if (!user) return back("google=error&msg=" + encodeURIComponent("session expirée, reconnecte-toi au CRM"));

  try {
    await connectWithCode(user.uid, code, purpose);
    return back(`google=connected&purpose=${purpose.toLowerCase()}`);
  } catch (e) {
    return back(`google=error&msg=${encodeURIComponent((e as Error).message)}`);
  }
}
