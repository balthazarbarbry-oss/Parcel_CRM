"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { emptyTrash } from "@/app/actions";
import { btn } from "@/lib/ui";
import { errorText } from "@/lib/format";

/** « Vider la corbeille » : confirmation explicite, puis les fiches affichées sont effacées pour de bon (celles supprimées entre-temps restent). */
export function EmptyTrashButton({ count, shownAt }: { count: number; shownAt: string }) {
  const router = useRouter();
  const [confirm, setConfirm] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();

  function run() {
    start(async () => {
      try {
        const r = await emptyTrash(shownAt);
        setMsg({ ok: true, text: `Corbeille vidée : ${r.deleted.toLocaleString("fr-FR")} fiche(s) effacée(s) définitivement.` });
        setConfirm(false);
        router.refresh();
      } catch (e) {
        setMsg({ ok: false, text: errorText(e, "Impossible de vider la corbeille") });
      }
    });
  }

  if (msg?.ok) return <p className="text-sm font-medium text-emerald-800" role="status">✓ {msg.text}</p>;
  if (!count) return null;
  return (
    <div className="flex flex-col gap-2">
      {!confirm ? (
        <button type="button" onClick={() => setConfirm(true)} className={`${btn("danger", "md")} self-start ring-1 ring-inset ring-red-200`} data-testid="empty-trash">
          Vider la corbeille ({count.toLocaleString("fr-FR")})
        </button>
      ) : (
        <div className="flex flex-col gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-950" role="alertdialog">
          <p>
            <strong>{count.toLocaleString("fr-FR")} fiche(s)</strong> vont être effacées définitivement, avec leurs contacts, leur historique et leurs tâches.
            <strong> Aucune restauration possible ensuite.</strong>
          </p>
          <span className="flex flex-wrap items-center gap-3">
            <button type="button" onClick={run} disabled={pending} className="rounded-lg bg-red-700 px-4 py-2 text-sm font-semibold text-white hover:bg-red-800 disabled:opacity-50">
              {pending ? "Effacement…" : "Oui, vider la corbeille"}
            </button>
            <button type="button" onClick={() => setConfirm(false)} disabled={pending} className="text-sm text-slate-700 hover:underline">
              Annuler
            </button>
          </span>
        </div>
      )}
      {msg && !msg.ok && <p className="text-sm font-medium text-red-700">{msg.text}</p>}
    </div>
  );
}
