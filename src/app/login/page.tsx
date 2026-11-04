import { prisma } from "@/lib/prisma";
import { login, setupAccounts } from "@/app/auth-actions";

export const metadata = { title: "Connexion" };

export const dynamic = "force-dynamic";

// Page de connexion sombre dans les deux thèmes (couleurs fixes : la palette, elle, s'inverse en mode nuit) : lumière de nuit et verre fumé.
const input = "w-full rounded-lg border border-white/15 bg-black/30 px-3 py-2.5 text-sm text-[#f5f5f7] placeholder:text-[#8e8e93] outline-none focus:border-[#8e8e93]";
const button = "rounded-lg bg-[#f5f5f7] px-4 py-2.5 text-sm font-semibold text-[#000] hover:bg-[#d1d1d6]";
const card = "flex flex-col gap-4 rounded-2xl border border-white/15 bg-white/[0.06] p-6 shadow-[inset_0_1px_0_0_rgb(255_255_255/0.16),0_30px_80px_-30px_rgb(0_0_0/0.9)] backdrop-blur-2xl backdrop-saturate-150";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; setup?: string }>;
}) {
  const { error, setup } = await searchParams;
  const users = await prisma.user.findMany({ orderBy: { createdAt: "asc" } });

  return (
    // Plein écran par-dessus la barre du haut : nuit orangée, grand logo blanc.
    <div className="fixed inset-0 z-20 flex items-center justify-center overflow-y-auto bg-[#050505] [background-image:var(--ambient-dark)] px-4 py-10 text-[#f5f5f7] [color-scheme:dark]" data-testid="login-page">
      <div className="flex w-full max-w-sm flex-col gap-10">
        <div className="flex flex-col items-center gap-4">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo-white.png" alt="" className="h-24 w-auto" />
          <h1 className="text-5xl font-semibold tracking-tight">Parcel</h1>
          <span className="-mt-2 text-xs font-semibold uppercase tracking-[0.3em] text-[#8e8e93]">CRM</span>
        </div>

        {users.length === 0 ? (
          <form action={setupAccounts} className={card}>
            <p className="text-sm text-[#8e8e93]">Première connexion : crée les deux comptes.</p>
            {[1, 2].map((i) => (
              <div key={i} className="flex flex-col gap-2 border-b border-[#2c2c2e] pb-4 last:border-0 last:pb-0">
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
            {error && <p className="text-sm text-[#ff6b6b]">{error}</p>}
            <button className={button}>
              Créer les comptes
            </button>
          </form>
        ) : (
          <form action={login} className={card}>
            {setup === "done" && <p className="text-sm text-[#4ade80]">Comptes créés, connecte-toi.</p>}
            {error && <p className="text-sm text-[#ff6b6b]">{error}</p>}
            <label className="flex flex-col gap-1 text-sm">
              <span className="font-medium text-[#8e8e93]">Compte</span>
              <select name="name" required defaultValue={users[0]?.name} className={input}>
                {users.map((u) => (
                  <option key={u.id} value={u.name}>
                    {u.displayName}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-sm">
              <span className="font-medium text-[#8e8e93]">Mot de passe</span>
              <input name="password" type="password" required autoFocus className={input} />
            </label>
            <button className={button}>
              Se connecter
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
