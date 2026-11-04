"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useTransition } from "react";
import { MessageCircle, Send, X } from "lucide-react";
import { shareWithColleague } from "@/app/actions";
import type { Conversation } from "@/lib/messages";
import { errorText } from "@/lib/format";

/**
 * « Partager » : envoie une fiche (entreprise ou tâche de l'agenda) à l'équipe ou à un collègue, avec un mot. Le message arrive dans la
 * messagerie avec la fiche en carte cliquable, et le destinataire est prévenu (pastille et notification).
 */
export function ShareButton({
  kind,
  id,
  label = "Partager",
  className = "",
  onShared,
}: {
  kind: "company" | "entry";
  id: string;
  label?: string;
  className?: string;
  onShared?: (to: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [convs, setConvs] = useState<Conversation[] | null>(null);
  const [to, setTo] = useState<string>("team");
  const [text, setText] = useState("");
  const [done, setDone] = useState<{ conv: string; title: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open || convs) return;
    let alive = true;
    fetch("/api/messages", { cache: "no-store" })
      .then((r) => r.json())
      .then((d: { conversations: Conversation[] }) => alive && setConvs(d.conversations ?? []))
      .catch(() => alive && setConvs([]));
    return () => {
      alive = false;
    };
  }, [open, convs]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !root.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  function send() {
    setError(null);
    start(async () => {
      try {
        const target = convs?.find((c) => (c.peerId ?? "team") === to);
        const r = await shareWithColleague(to, text, { kind, id });
        setDone({ conv: r.conv, title: target?.title ?? "l'équipe" });
        setText("");
        onShared?.(target?.title ?? "l'équipe");
      } catch (e) {
        setError(errorText(e, "Envoi impossible"));
      }
    });
  }

  return (
    <div ref={root} className="relative inline-block">
      <button
        type="button"
        onClick={() => {
          setOpen((o) => !o);
          setDone(null);
        }}
        className={className || "inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"}
        aria-expanded={open}
      >
        <MessageCircle aria-hidden className="h-4 w-4" />
        {label}
      </button>
      {open && (
        <div className="absolute z-50 mt-2 w-[min(92vw,340px)] rounded-xl max-sm:fixed max-sm:inset-x-2 max-sm:top-20 max-sm:mt-0 max-sm:w-auto sm:right-0 bg-white p-3 text-left text-sm text-slate-900 shadow-2xl ring-1 ring-black/10">
          <div className="mb-2 flex items-center justify-between">
            <p className="font-semibold">Envoyer à…</p>
            <button type="button" onClick={() => setOpen(false)} aria-label="Fermer" className="rounded p-0.5 text-slate-400 hover:bg-slate-100">
              <X aria-hidden className="h-4 w-4" />
            </button>
          </div>
          {done ? (
            <div className="flex flex-col items-start gap-2 py-2">
              <p className="font-medium text-emerald-700">✓ Envoyé à {done.title}</p>
              <Link href={`/messages?c=${encodeURIComponent(done.conv)}`} className="text-sm font-semibold text-blue-800 hover:underline">
                Ouvrir la conversation →
              </Link>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap gap-1.5">
                {(convs ?? []).map((c) => {
                  const key = c.peerId ?? "team";
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setTo(key)}
                      className={`rounded-full px-3 py-1 text-xs font-semibold ring-1 transition-colors ${to === key ? "bg-brand text-on-brand ring-slate-900" : "bg-white text-slate-700 ring-slate-200 hover:bg-slate-50"}`}
                    >
                      {c.peerId ? c.title : "Équipe"}
                    </button>
                  );
                })}
                {!convs && <span className="text-xs text-slate-400">Chargement…</span>}
              </div>
              <textarea
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    send();
                  }
                }}
                rows={2}
                placeholder="Un mot (facultatif) : « tu peux la rappeler ? »"
                className="mt-2 w-full resize-none rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100"
              />
              {error && <p className="mt-1 text-xs text-red-600">{error}</p>}
              <button
                type="button"
                disabled={pending || !convs}
                onClick={send}
                className="mt-2 inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-brand px-3 py-2 text-sm font-semibold text-on-brand hover:bg-brand-strong disabled:opacity-50"
              >
                <Send aria-hidden className="h-4 w-4" />
                {pending ? "Envoi…" : "Envoyer"}
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
