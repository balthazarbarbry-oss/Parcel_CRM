"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { format, isToday, isYesterday } from "date-fns";
import { fr } from "date-fns/locale";
import { ArrowLeft, Building2, CalendarDays, Hash, Send, Trash2, Users, X } from "lucide-react";
import { postMessage, removeMessage } from "@/app/actions";
import type { ChatMessage, Conversation } from "@/lib/messages";

type Company = { id: string; name: string; city: string | null };
type Pending = ChatMessage & { pending?: boolean; failed?: boolean };

const POLL_MS = 5000;
const URL_RE = /(https?:\/\/[^\s]+)/g;

function dayLabel(iso: string) {
  const d = new Date(iso);
  if (isToday(d)) return "Aujourd'hui";
  if (isYesterday(d)) return "Hier";
  return format(d, "EEEE d MMMM", { locale: fr });
}
function shortTime(iso: string) {
  const d = new Date(iso);
  return isToday(d) ? format(d, "HH:mm") : isYesterday(d) ? "hier" : format(d, "d MMM", { locale: fr });
}

/** Texte d'un message : liens cliquables et @mentions mises en valeur. */
function RichText({ text, mine, names }: { text: string; mine: boolean; names: string[] }) {
  const alt = names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).concat("équipe", "tous").join("|");
  const mention = new RegExp(`(@(?:${alt}))`, "gi");
  const isMention = new RegExp(`^@(?:${alt})$`, "i");
  return (
    <>
      {text.split(URL_RE).map((part, i) =>
        /^https?:\/\//.test(part) ? (
          <a key={i} href={part} target="_blank" rel="noopener noreferrer" className={`break-all underline ${mine ? "text-sky-200" : "text-blue-700"}`}>
            {part}
          </a>
        ) : (
          part.split(mention).map((bit, j) =>
            isMention.test(bit) ? (
              <span key={`${i}-${j}`} className={`rounded px-0.5 font-semibold ${mine ? "bg-white/15" : "bg-blue-100 text-blue-900"}`}>
                {bit}
              </span>
            ) : (
              bit
            )
          )
        )
      )}
    </>
  );
}

function Avatar({ name, color, team, size = "h-10 w-10" }: { name: string; color?: string; team?: boolean; size?: string }) {
  return (
    <span className={`flex shrink-0 items-center justify-center rounded-full font-bold text-white ${size} ${team ? "bg-gradient-to-br from-blue-900 to-violet-600" : (color ?? "bg-slate-500")}`}>
      {team ? <Users aria-hidden className="h-[45%] w-[45%]" /> : name.charAt(0).toUpperCase()}
    </span>
  );
}

/**
 * Messagerie de l'équipe : conversations à gauche (non lus en évidence), fil à droite. Envoi avec Entrée, citation d'une fiche avec #,
 * @mentions, liens cliquables ; les nouveaux messages arrivent tout seuls (toutes les 5 s quand la page est visible).
 */
export function MessagesApp({
  me,
  initialConv,
  startOnThread,
  initialConversations,
  initialMessages,
  colors,
}: {
  me: { id: string; name: string };
  initialConv: string;
  startOnThread: boolean;
  initialConversations: Conversation[];
  initialMessages: ChatMessage[];
  colors: Record<string, string>;
}) {
  const [conv, setConv] = useState(initialConv);
  const [convs, setConvs] = useState(initialConversations);
  const [messages, setMessages] = useState<Pending[]>(initialMessages);
  const [text, setText] = useState("");
  const [ref, setRef] = useState<Company | null>(null);
  const [picker, setPicker] = useState(false);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Company[]>([]);
  const [mobileThread, setMobileThread] = useState(startOnThread);
  const [loading, setLoading] = useState(false);
  const [, start] = useTransition();
  const list = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const convRef = useRef(conv);
  const seq = useRef(0);

  const current = convs.find((c) => c.conv === conv);
  const names = useMemo(() => convs.filter((c) => c.peerId).map((c) => c.title).concat(me.name), [convs, me.name]);
  const lastTs = messages.filter((m) => !m.pending).at(-1)?.ts;

  const scrollDown = useCallback((smooth = true) => {
    requestAnimationFrame(() => list.current?.scrollTo({ top: list.current.scrollHeight, behavior: smooth ? "smooth" : "auto" }));
  }, []);

  useEffect(() => {
    scrollDown(false);
  }, [conv, scrollDown]);

  // Nouveaux messages et non lus : toutes les 5 s quand la page est visible, et au retour sur l'onglet.
  useEffect(() => {
    let alive = true;
    const tick = async () => {
      if (document.visibilityState !== "visible") return;
      const c = convRef.current;
      try {
        const res = await fetch(`/api/messages?conv=${encodeURIComponent(c)}&read=1${lastTs ? `&after=${lastTs}` : ""}`, { cache: "no-store" });
        if (!res.ok || !alive || convRef.current !== c) return;
        const data = (await res.json()) as { conversations: Conversation[]; messages: ChatMessage[] };
        setConvs(data.conversations.map((x) => (x.conv === c ? { ...x, unread: 0 } : x)));
        if (data.messages.length) {
          setMessages((m) => {
            const known = new Set(m.map((x) => x.key));
            const fresh = data.messages.filter((x) => !known.has(x.key));
            if (!fresh.length) return m;
            return [...m.filter((x) => !(x.pending && fresh.some((f) => f.mine && f.text === x.text))), ...fresh];
          });
          const el = list.current;
          if (el && el.scrollHeight - el.scrollTop - el.clientHeight < 160) scrollDown();
        }
      } catch {}
    };
    const timer = setInterval(tick, POLL_MS);
    const onVis = () => document.visibilityState === "visible" && tick();
    document.addEventListener("visibilitychange", onVis);
    return () => {
      alive = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [lastTs, scrollDown]);

  // Recherche d'une fiche à citer (#).
  useEffect(() => {
    const q = query.trim();
    if (!picker || q.length < 2) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      fetch(`/api/companies/search?q=${encodeURIComponent(q)}`, { signal: controller.signal })
        .then((r) => r.json())
        .then((d: Company[]) => setResults(d.slice(0, 6)))
        .catch(() => {});
    }, 180);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, picker]);

  async function open(next: string) {
    setMobileThread(true);
    if (next === conv) return;
    convRef.current = next;
    setConv(next);
    setMessages([]);
    setLoading(true);
    window.history.replaceState(null, "", `/messages?c=${encodeURIComponent(next)}`);
    try {
      const res = await fetch(`/api/messages?conv=${encodeURIComponent(next)}&read=1`, { cache: "no-store" });
      const data = (await res.json()) as { conversations: Conversation[]; messages: ChatMessage[] };
      if (convRef.current !== next) return;
      setMessages(data.messages);
      setConvs(data.conversations.map((x) => (x.conv === next ? { ...x, unread: 0 } : x)));
    } finally {
      setLoading(false);
      scrollDown(false);
      box.current?.focus();
    }
  }

  function send(body = text) {
    const clean = body.trim();
    if (!clean && !ref) return;
    const tmpKey = `tmp:${++seq.current}`;
    const now = new Date();
    const optimistic: Pending = {
      key: tmpKey,
      conv,
      from: me.id,
      fromName: me.name,
      text: clean,
      at: now.toISOString(),
      ts: String(now.getTime()).padStart(13, "0"),
      ref: ref ? { kind: "company", id: ref.id, label: ref.name, href: `/companies/${ref.id}`, detail: ref.city } : null,
      mine: true,
      pending: true,
    };
    setMessages((m) => [...m, optimistic]);
    setText("");
    const attached = ref;
    setRef(null);
    scrollDown();
    const target = conv;
    start(async () => {
      try {
        const saved = await postMessage(target, clean, attached ? { kind: "company", id: attached.id } : null);
        if (convRef.current !== target) return;
        setMessages((m) => (m.some((x) => x.key === saved.key) ? m.filter((x) => x.key !== tmpKey) : m.map((x) => (x.key === tmpKey ? saved : x))));
        setConvs((cs) => cs.map((c) => (c.conv === target ? { ...c, last: { text: saved.text || `📎 ${saved.ref?.label ?? ""}`, fromName: "Vous", at: saved.at } } : c)));
      } catch {
        setMessages((m) => m.map((x) => (x.key === tmpKey ? { ...x, pending: false, failed: true } : x)));
      }
    });
  }

  function remove(key: string) {
    setMessages((m) => m.filter((x) => x.key !== key));
    start(async () => {
      try {
        await removeMessage(key);
      } catch {}
    });
  }

  const totalUnread = convs.reduce((s, c) => s + c.unread, 0);

  return (
    <div className="-mx-2 flex h-[calc(100dvh-270px)] min-h-[420px] md:h-[calc(100vh-180px)] md:min-h-[480px] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm sm:mx-0">
      {/* Conversations */}
      <aside className={`${mobileThread ? "hidden" : "flex"} w-full flex-col border-r border-slate-200 md:flex md:w-80`}>
        <div className="border-b border-slate-100 px-4 py-4">
          <h1 className="text-xl font-semibold tracking-tight">Messages</h1>
          <p className="text-xs text-slate-500">{totalUnread > 0 ? `${totalUnread} non lu${totalUnread > 1 ? "s" : ""}` : "Tout est lu ✓"}</p>
        </div>
        <ul className="flex-1 overflow-y-auto p-2">
          {convs.map((c) => {
            const active = c.conv === conv;
            return (
              <li key={c.conv}>
                <button
                  type="button"
                  onClick={() => open(c.conv)}
                  className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors ${active ? "bg-blue-50 ring-1 ring-blue-100" : "hover:bg-slate-50"}`}
                >
                  <Avatar name={c.title} color={c.peerId ? colors[c.peerId] : undefined} team={!c.peerId} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline justify-between gap-2">
                      <span className={`truncate text-sm ${c.unread ? "font-bold text-slate-900" : "font-semibold text-slate-800"}`}>{c.title}</span>
                      {c.last && <span className="shrink-0 text-[11px] text-slate-400">{shortTime(c.last.at)}</span>}
                    </span>
                    <span className="flex items-center justify-between gap-2">
                      <span className={`truncate text-xs ${c.unread ? "font-semibold text-slate-700" : "text-slate-500"}`}>
                        {c.last ? `${c.last.fromName === "Vous" || !c.peerId ? `${c.last.fromName} : ` : ""}${c.last.text}` : c.peerId ? "Démarrer la conversation" : "Le fil de toute l'équipe"}
                      </span>
                      {c.unread > 0 && <span className="flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-blue-600 px-1.5 text-[11px] font-bold text-white">{c.unread}</span>}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </aside>

      {/* Fil */}
      <section className={`${mobileThread ? "flex" : "hidden"} min-w-0 flex-1 flex-col md:flex`}>
        <header className="flex items-center gap-3 border-b border-slate-100 px-4 py-3">
          <button type="button" onClick={() => setMobileThread(false)} className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 md:hidden" aria-label="Retour aux conversations">
            <ArrowLeft aria-hidden className="h-5 w-5" />
          </button>
          <Avatar name={current?.title ?? ""} color={current?.peerId ? colors[current.peerId] : undefined} team={!current?.peerId} size="h-9 w-9 text-sm" />
          <div className="min-w-0">
            <p className="truncate font-semibold text-slate-900">{current?.title ?? "Équipe"}</p>
            <p className="text-xs text-slate-500">{current?.peerId ? "Conversation privée" : "Tout le monde voit ces messages"}</p>
          </div>
        </header>

        <div ref={list} className="flex-1 overflow-y-auto bg-slate-50/60 px-3 py-4 sm:px-6">
          {loading ? (
            <p className="py-10 text-center text-sm text-slate-400">Chargement…</p>
          ) : messages.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center gap-2 text-center">
              <span className="text-4xl">👋</span>
              <p className="font-semibold text-slate-700">Dis bonjour !</p>
              <p className="max-w-xs text-sm text-slate-500">Une question sur un prospect, une démo à reprendre ? Tape # pour citer une fiche.</p>
            </div>
          ) : (
            <ol className="flex flex-col gap-0.5">
              {messages.map((m, i) => {
                const prev = messages[i - 1];
                const newDay = !prev || dayLabel(prev.at) !== dayLabel(m.at);
                const grouped = !newDay && prev && prev.from === m.from && new Date(m.at).getTime() - new Date(prev.at).getTime() < 5 * 60_000;
                return (
                  <li key={m.key} className="flex flex-col">
                    {newDay && (
                      <div className="my-3 flex items-center gap-3">
                        <span className="h-px flex-1 bg-slate-200" />
                        <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-400 first-letter:uppercase">{dayLabel(m.at)}</span>
                        <span className="h-px flex-1 bg-slate-200" />
                      </div>
                    )}
                    <div className={`group flex items-end gap-2 ${m.mine ? "flex-row-reverse" : ""} ${grouped ? "" : "mt-2"} animate-[slideUp_.18s_ease-out]`}>
                      {!m.mine && (grouped ? <span className="w-8 shrink-0" /> : <Avatar name={m.fromName} color={colors[m.from]} size="h-8 w-8 text-xs" />)}
                      <div className={`flex max-w-[78%] flex-col ${m.mine ? "items-end" : "items-start"}`}>
                        {!m.mine && !grouped && !current?.peerId && <span className="mb-0.5 ml-1 text-[11px] font-semibold text-slate-500">{m.fromName}</span>}
                        {m.text && (
                          <div
                            className={`whitespace-pre-wrap break-words rounded-2xl px-3.5 py-2 text-sm leading-relaxed shadow-sm ${
                              m.mine ? "rounded-br-md bg-blue-950 text-white" : "rounded-bl-md bg-white text-slate-800 ring-1 ring-slate-200"
                            } ${m.pending ? "opacity-60" : ""} ${m.failed ? "ring-2 ring-red-400" : ""} ${/^\p{Extended_Pictographic}{1,3}$/u.test(m.text) ? "!bg-transparent !px-0 !py-0 text-4xl !shadow-none !ring-0" : ""}`}
                          >
                            <RichText text={m.text} mine={m.mine} names={names} />
                          </div>
                        )}
                        {m.ref && (
                          <Link
                            href={m.ref.href}
                            className={`mt-1 flex items-center gap-2.5 rounded-xl bg-white px-3 py-2 text-left text-sm shadow-sm ring-1 ring-slate-200 transition-colors hover:bg-slate-50 hover:ring-blue-300`}
                          >
                            <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${m.ref.kind === "company" ? "bg-blue-100 text-blue-800" : "bg-emerald-100 text-emerald-800"}`}>
                              {m.ref.kind === "company" ? <Building2 aria-hidden className="h-4 w-4" /> : <CalendarDays aria-hidden className="h-4 w-4" />}
                            </span>
                            <span className="min-w-0">
                              <span className="block truncate font-semibold text-slate-900">{m.ref.label}</span>
                              {m.ref.detail && <span className="block truncate text-xs text-slate-500 first-letter:uppercase">{m.ref.detail}</span>}
                            </span>
                          </Link>
                        )}
                        <span className="mx-1 mt-0.5 flex items-center gap-2 text-[10px] text-slate-400 opacity-0 transition-opacity group-hover:opacity-100">
                          {m.failed ? <span className="text-red-500 opacity-100">Échec de l&apos;envoi</span> : m.pending ? "Envoi…" : format(new Date(m.at), "HH:mm")}
                          {m.mine && !m.pending && (
                            <button type="button" onClick={() => remove(m.key)} aria-label="Supprimer le message" className="text-slate-300 hover:text-red-500">
                              <Trash2 aria-hidden className="h-3 w-3" />
                            </button>
                          )}
                        </span>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
        </div>

        {/* Saisie */}
        <div className="relative border-t border-slate-100 p-3">
          {picker && (
            <div className="absolute bottom-full left-3 right-3 mb-2 rounded-xl bg-white p-2 shadow-2xl ring-1 ring-slate-900/10 sm:right-auto sm:w-80">
              <div className="flex items-center gap-2 px-1 pb-1">
                <Hash aria-hidden className="h-4 w-4 text-slate-400" />
                <input
                  autoFocus
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") setPicker(false);
                    if (e.key === "Enter" && results[0]) {
                      e.preventDefault();
                      setRef(results[0]);
                      setPicker(false);
                      setQuery("");
                      box.current?.focus();
                    }
                  }}
                  placeholder="Citer une entreprise…"
                  className="w-full py-1 text-sm focus:outline-none"
                />
                <button type="button" onClick={() => setPicker(false)} aria-label="Fermer" className="rounded p-0.5 text-slate-400 hover:bg-slate-100">
                  <X aria-hidden className="h-4 w-4" />
                </button>
              </div>
              <ul>
                {query.trim().length >= 2 &&
                  results.map((c) => (
                    <li key={c.id}>
                      <button
                        type="button"
                        onClick={() => {
                          setRef(c);
                          setPicker(false);
                          setQuery("");
                          box.current?.focus();
                        }}
                        className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left text-sm hover:bg-slate-50"
                      >
                        <span className="font-medium">{c.name}</span>
                        <span className="text-xs text-slate-400">{c.city}</span>
                      </button>
                    </li>
                  ))}
              </ul>
            </div>
          )}
          {ref && (
            <div className="mb-2 inline-flex items-center gap-2 rounded-full bg-blue-50 py-1 pl-3 pr-1 text-xs font-semibold text-blue-900 ring-1 ring-blue-200">
              <Building2 aria-hidden className="h-3.5 w-3.5" /> {ref.name}
              <button type="button" onClick={() => setRef(null)} aria-label="Retirer la fiche" className="rounded-full p-0.5 hover:bg-blue-100">
                <X aria-hidden className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
          <div className="flex items-end gap-2">
            <button
              type="button"
              onClick={() => setPicker((p) => !p)}
              title="Citer une fiche (#)"
              aria-label="Citer une fiche"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100 hover:text-blue-800"
            >
              <Hash aria-hidden className="h-5 w-5" />
            </button>
            <textarea
              ref={box}
              value={text}
              onChange={(e) => {
                const v = e.target.value;
                if (v.endsWith("#") && (v.length === 1 || /\s#$/.test(v))) {
                  setText(v.slice(0, -1));
                  setPicker(true);
                  return;
                }
                setText(v);
                e.target.style.height = "auto";
                e.target.style.height = `${Math.min(160, e.target.scrollHeight)}px`;
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  send();
                  (e.target as HTMLTextAreaElement).style.height = "auto";
                }
              }}
              rows={1}
              placeholder={`Message ${current?.peerId ? `à ${current.title}` : "à l'équipe"}…  (# pour citer une fiche)`}
              className="max-h-40 min-h-10 flex-1 resize-none rounded-2xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-sm focus:border-blue-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-100"
            />
            {text.trim() || ref ? (
              <button type="button" onClick={() => send()} aria-label="Envoyer" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-blue-950 text-white shadow-sm transition-transform hover:scale-105 hover:bg-blue-900">
                <Send aria-hidden className="h-4 w-4" />
              </button>
            ) : (
              <button type="button" onClick={() => send("👍")} aria-label="Envoyer un pouce levé" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-xl transition-transform hover:scale-125">
                👍
              </button>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
