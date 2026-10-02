"use client";

import { useEffect, useState } from "react";

type Health = { ok: boolean; missing: string[]; sql: string; error?: string };

/**
 * Page d'erreur du CRM. Si le plantage vient d'une migration SQL oubliée (le cas le plus fréquent après un déploiement),
 * elle affiche exactement le SQL à lancer dans Supabase au lieu d'un simple identifiant d'erreur.
 */
export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const [health, setHealth] = useState<Health | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    fetch("/api/health")
      .then((r) => r.json() as Promise<Health>)
      .then(setHealth)
      .catch(() => setHealth(null));
  }, []);

  const outdated = health && health.missing.length > 0;

  return (
    <div className="mx-auto max-w-2xl flex flex-col gap-4 py-10">
      <h1 className="text-2xl font-semibold tracking-tight">Cette page n&apos;a pas pu se charger</h1>

      {outdated ? (
        <div className="rounded-lg border-2 border-amber-300 bg-amber-50 p-4 flex flex-col gap-3 text-sm">
          <p className="font-semibold text-amber-900">
            La base de données n&apos;est pas à jour : il manque {health.missing.length} colonne{health.missing.length > 1 ? "s" : ""} attendue
            {health.missing.length > 1 ? "s" : ""} par cette version du CRM ({health.missing.join(", ")}).
          </p>
          <p className="text-amber-900">
            Dans Supabase → SQL Editor → New query, colle ce SQL puis clique sur Run (il peut être relancé sans risque), et recharge cette page :
          </p>
          <pre className="rounded-md bg-white border border-amber-200 p-3 text-xs overflow-x-auto whitespace-pre-wrap">{health.sql}</pre>
          <button
            type="button"
            onClick={() => {
              navigator.clipboard?.writeText(health.sql).then(() => setCopied(true)).catch(() => {});
            }}
            className="self-start rounded-md bg-amber-600 text-white font-semibold px-4 py-2 hover:bg-amber-700"
          >
            {copied ? "SQL copié" : "Copier le SQL"}
          </button>
        </div>
      ) : (
        <p className="text-sm text-slate-600">
          Une erreur est survenue côté serveur.{health?.error ? ` La base de données ne répond pas : ${health.error}.` : " Réessaie dans un instant ; si ça continue, envoie-moi l'identifiant ci-dessous."}
        </p>
      )}

      <div className="flex items-center gap-4 text-sm">
        <button type="button" onClick={reset} className="rounded-lg bg-blue-950 text-white shadow-sm px-4 py-2 hover:bg-blue-900">
          Réessayer
        </button>
        {error.digest && <span className="text-slate-500">Identifiant : {error.digest}</span>}
      </div>
    </div>
  );
}
