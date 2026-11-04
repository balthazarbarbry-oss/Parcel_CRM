"use client";

import { useState, useTransition } from "react";
import { generateExtensionToken, revokeMyExtensionToken } from "@/app/actions";

/** Clé de l'extension LinkedIn : on la crée (elle ne s'affiche qu'une fois), on la copie dans l'extension, on peut la révoquer. */
export function ExtensionKeyPanel({ crmUrl, active }: { crmUrl: string; active: { createdAt: string } | null }) {
  const [token, setToken] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [hasKey, setHasKey] = useState(!!active);

  const copy = (key: string, text: string) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopied(key);
    setTimeout(() => setCopied((c) => (c === key ? null : c)), 1500);
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">Adresse du CRM</span>
        <div className="flex items-center gap-2">
          <code className="rounded-md border border-slate-200 bg-slate-50 px-3 py-1.5 text-sm">{crmUrl}</code>
          <button type="button" onClick={() => copy("url", crmUrl)} className="rounded-md border border-black/15 px-2.5 py-1 text-sm hover:bg-slate-50">
            {copied === "url" ? "Copiée" : "Copier"}
          </button>
        </div>
      </div>

      <div className="flex flex-col gap-1">
        <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">Ma clé</span>
        {token ? (
          <div className="flex flex-col gap-2 rounded-lg border-2 border-emerald-300 bg-emerald-50 p-3">
            <div className="flex flex-wrap items-center gap-2">
              <code className="break-all rounded-md bg-white px-3 py-1.5 text-sm">{token}</code>
              <button type="button" onClick={() => copy("token", token)} className="rounded-md bg-brand px-3 py-1.5 text-sm font-semibold text-on-brand hover:bg-brand-strong">
                {copied === "token" ? "Copiée" : "Copier la clé"}
              </button>
            </div>
            <p className="text-xs text-emerald-900">Colle-la maintenant dans l&apos;extension : elle ne sera plus affichée. Garde-la pour toi (elle permet d&apos;ajouter des contacts en ton nom).</p>
          </div>
        ) : (
          <p className="text-sm text-slate-600">
            {hasKey && active ? `Une clé est active (créée le ${new Date(active.createdAt).toLocaleDateString("fr-FR")}).` : "Aucune clé active."}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={pending}
            onClick={() =>
              startTransition(async () => {
                setToken(await generateExtensionToken());
                setHasKey(true);
              })
            }
            className="rounded-md bg-brand px-4 py-2 text-sm font-semibold text-on-brand hover:bg-brand-strong disabled:opacity-60"
          >
            {hasKey ? "Créer une nouvelle clé (remplace l'ancienne)" : "Créer ma clé"}
          </button>
          {hasKey && (
            <button
              type="button"
              disabled={pending}
              onClick={() =>
                startTransition(async () => {
                  await revokeMyExtensionToken();
                  setToken(null);
                  setHasKey(false);
                })
              }
              className="rounded-md px-3 py-2 text-sm text-red-700 hover:bg-red-50 disabled:opacity-60"
            >
              Révoquer
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
