import Link from "next/link";
import { cookies } from "next/headers";
import { logout } from "@/app/auth-actions";
import { SESSION_COOKIE, verifySessionToken } from "@/lib/session";

const links = [
  { href: "/", label: "Tableau de bord" },
  { href: "/companies", label: "Entreprises" },
  { href: "/pipeline", label: "Pipeline" },
  { href: "/produits", label: "Produits" },
  { href: "/admin", label: "Admin" },
  { href: "/calendar", label: "Calendrier" },
  { href: "/gestion", label: "Gestion" },
];

export async function NavBar() {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const session = await verifySessionToken(token);

  if (!session) {
    return (
      <header className="bg-[#0a1029] text-white">
        <div className="mx-auto w-full max-w-6xl px-6 py-4 flex items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo-white.png" alt="Logo" className="h-10 w-auto" />
          <span className="font-semibold tracking-tight text-2xl">CRM</span>
        </div>
      </header>
    );
  }

  return (
    <header className="bg-[#0a1029] text-white sticky top-0 z-10 shadow-sm">
      <div className="mx-auto w-full max-w-6xl px-6 py-4 flex flex-col items-center gap-3 lg:grid lg:grid-cols-[1fr_auto_1fr]">
        <Link href="/" className="flex items-center gap-3 lg:justify-self-start" aria-label="CRM">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo-white.png" alt="Logo" className="h-10 w-auto" />
          <span className="font-semibold tracking-tight text-2xl">CRM</span>
        </Link>
        <nav className="flex gap-x-[clamp(12px,calc(12px_+_(100vw_-_1024px)_*_0.116),44px)] gap-y-2 text-[15px] flex-wrap items-center justify-center">
          {links.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className="text-blue-100 hover:text-white transition-colors whitespace-nowrap"
            >
              {link.label}
            </Link>
          ))}
        </nav>
        <div className="flex items-center gap-3 lg:justify-end">
          <Link
            href="/today"
            className="rounded-md bg-white text-blue-950 font-semibold px-3.5 py-1.5 text-[15px] hover:bg-blue-50 transition-colors"
          >
            Aujourd&apos;hui
          </Link>
          <div className="flex items-center gap-2 text-sm text-blue-100 whitespace-nowrap">
            <span>{session.displayName}</span>
            <form action={logout}>
              <button className="underline hover:text-white">Déconnexion</button>
            </form>
          </div>
        </div>
      </div>
    </header>
  );
}
