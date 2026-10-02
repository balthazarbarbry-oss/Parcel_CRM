import { prisma } from "@/lib/prisma";
import { login, setupAccounts } from "@/app/auth-actions";

export const dynamic = "force-dynamic";

const input = "border border-black/15 rounded-md px-3 py-2 text-sm w-full";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; setup?: string }>;
}) {
  const { error, setup } = await searchParams;
  const users = await prisma.user.findMany({ orderBy: { createdAt: "asc" } });

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50 px-4">
      <div className="w-full max-w-sm flex flex-col gap-6">
        <div className="flex flex-col items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo-white.png" alt="Logo" className="h-14 w-auto bg-blue-950 rounded-xl p-3" />
          <h1 className="text-xl font-semibold">Parcel CRM</h1>
        </div>

        {users.length === 0 ? (
          <form action={setupAccounts} className="flex flex-col gap-4 bg-white border border-black/10 rounded-lg p-6">
            <p className="text-sm text-slate-600">Première connexion : crée les deux comptes.</p>
            {[1, 2].map((i) => (
              <div key={i} className="flex flex-col gap-2 pb-4 border-b border-black/10 last:border-0 last:pb-0">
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
            <button className="rounded-md bg-blue-950 text-white text-sm px-4 py-2 hover:bg-blue-900">
              Créer les comptes
            </button>
          </form>
        ) : (
          <form action={login} className="flex flex-col gap-4 bg-white border border-black/10 rounded-lg p-6">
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
            <button className="rounded-md bg-blue-950 text-white text-sm px-4 py-2 hover:bg-blue-900">
              Se connecter
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
