import { prisma } from "@/lib/prisma";
import { login, setupAccounts } from "@/app/auth-actions";

export const dynamic = "force-dynamic";

const input = "border border-slate-300 rounded-lg px-3 py-2.5 text-sm w-full bg-white focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; setup?: string }>;
}) {
  const { error, setup } = await searchParams;
  const users = await prisma.user.findMany({ orderBy: { createdAt: "asc" } });

  return (
    <div className="relative flex min-h-[calc(100vh-8rem)] items-center justify-center overflow-hidden px-4">
      <div aria-hidden className="pointer-events-none absolute -top-32 left-1/2 h-[480px] w-[720px] -translate-x-1/2 rounded-full bg-gradient-to-br from-blue-400/25 via-violet-400/20 to-sky-300/20 blur-3xl" />
      <div className="relative w-full max-w-sm flex flex-col gap-6">
        <div className="flex flex-col items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo-white.png" alt="Logo" className="h-16 w-auto rounded-2xl bg-gradient-to-br from-blue-950 to-violet-800 p-3.5 shadow-lg shadow-blue-950/30" />
          <h1 className="text-2xl font-bold tracking-tight">Parcel CRM</h1>
          <p className="-mt-2 text-sm text-slate-500">Content de te revoir 👋</p>
        </div>

        {users.length === 0 ? (
          <form action={setupAccounts} className="flex flex-col gap-4 bg-white/90 backdrop-blur border border-slate-200/80 rounded-2xl p-6 shadow-xl shadow-slate-900/5">
            <p className="text-sm text-slate-600">Première connexion : crée les deux comptes.</p>
            {[1, 2].map((i) => (
              <div key={i} className="flex flex-col gap-2 pb-4 border-b border-slate-200 last:border-0 last:pb-0">
                <input
                  name={`name${i}`}
                  placeholder="Prénom"
                  defaultValue={i === 1 ? "Balthazar" : "Vianney"}
                  required
                  className={input}
                />
                <input
                  name={`password${i}`}
                  type="password"
                  placeholder="Mot de passe (4 caractères min.)"
                  required
                  minLength={4}
                  className={input}
                />
              </div>
            ))}
            {error && <p className="text-sm text-red-600">{error}</p>}
            <button className="rounded-lg bg-blue-950 text-white shadow-sm shadow-blue-950/30 text-sm font-semibold px-4 py-2.5 hover:bg-blue-900">
              Créer les comptes
            </button>
          </form>
        ) : (
          <form action={login} className="flex flex-col gap-4 bg-white/90 backdrop-blur border border-slate-200/80 rounded-2xl p-6 shadow-xl shadow-slate-900/5">
            {setup === "done" && <p className="text-sm text-emerald-700">Comptes créés, connecte-toi.</p>}
            {error && <p className="text-sm text-red-600">{error}</p>}
            <label className="flex flex-col gap-1 text-sm">
              <span className="font-medium text-slate-700">Compte</span>
              <select name="name" required defaultValue={users[0]?.name} className={input}>
                {users.map((u) => (
                  <option key={u.id} value={u.name}>
                    {u.displayName}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-sm">
              <span className="font-medium text-slate-700">Mot de passe</span>
              <input name="password" type="password" required autoFocus className={input} />
            </label>
            <button className="rounded-lg bg-blue-950 text-white shadow-sm shadow-blue-950/30 text-sm font-semibold px-4 py-2.5 hover:bg-blue-900">
              Se connecter
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
