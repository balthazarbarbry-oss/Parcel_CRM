import Link from "next/link";
import { headers } from "next/headers";
import {
  addDays,
  addMonths,
  addWeeks,
  eachDayOfInterval,
  endOfDay,
  endOfMonth,
  endOfWeek,
  format,
  startOfDay,
  startOfMonth,
  startOfWeek,
  subMonths,
  subWeeks,
} from "date-fns";
import { fr } from "date-fns/locale";
import { prisma } from "@/lib/prisma";
import { createCalendarEntry, disconnectGoogle, planWeek } from "@/app/actions";
import { CompanyPicker } from "@/components/CompanyPicker";
import { CalendarBoard } from "@/components/CalendarBoard";
import { ConfirmButton } from "@/components/ConfirmButton";
import { buildDays } from "@/lib/calendarData";
import { getGoogleAccount, googleConfig, isGoogleConfigured, listConnectedAccounts, syncGoogle } from "@/lib/google";
import { currentUser } from "@/lib/currentUser";
import { getIcsToken } from "@/lib/settings";
import { calendarEntryTypeLabels, pipelineStatusLabels, pipelineStatusOrder, voletLabels, voletOrder } from "@/lib/labels";

export const dynamic = "force-dynamic";

const input = "border border-black/15 rounded-md px-3 py-2 text-sm";
const darkInput = "rounded-md bg-white text-slate-900 placeholder:text-slate-400 border-0 px-3 py-2 text-sm";
const primaryBtn = "rounded-md bg-blue-950 text-white text-sm px-4 py-2 hover:bg-blue-900 transition-colors";
const ghostBtn = "rounded-md border border-black/15 px-3 py-1.5 hover:bg-slate-50";

export default async function CalendarPage({
  searchParams,
}: {
  searchParams: Promise<{ week?: string; date?: string; view?: string; google?: string; purpose?: string; msg?: string; who?: string }>;
}) {
  const sp = await searchParams;
  const view = sp.view === "month" ? "month" : "week";
  const raw = sp.date ?? sp.week;
  const parsed = raw ? new Date(raw) : new Date();
  const anchor = Number.isNaN(parsed.getTime()) ? new Date() : parsed;

  const weekStart = startOfWeek(anchor, { weekStartsOn: 1 });
  const monthStart = startOfMonth(anchor);
  const rangeStart = view === "month" ? startOfWeek(monthStart, { weekStartsOn: 1 }) : weekStart;
  const rangeEnd = view === "month" ? endOfWeek(endOfMonth(anchor), { weekStartsOn: 1 }) : endOfWeek(weekStart, { weekStartsOn: 1 });
  const days = eachDayOfInterval({ start: rangeStart, end: rangeEnd });

  const [sync, allEntries, users, user] = await Promise.all([
    syncGoogle(startOfDay(rangeStart), endOfDay(rangeEnd)),
    prisma.calendarEntry.findMany({
      where: { date: { gte: startOfDay(rangeStart), lte: endOfDay(rangeEnd) } },
      orderBy: [{ date: "asc" }, { createdAt: "asc" }],
      include: { company: true, contact: true, owner: { select: { displayName: true } } },
    }),
    prisma.user.findMany({ orderBy: { createdAt: "asc" } }),
    currentUser(),
  ]);

  const restricted = user?.role === "RESTRICTED";
  const who = restricted ? "me" : (sp.who ?? "all");
  const entries = who === "all" ? allEntries : allEntries.filter((e) => e.ownerId === (who === "me" ? user?.uid : who));
  const externalFiltered =
    who === "all"
      ? sync.external
      : sync.external.filter((x) => x.ownerName === (who === "me" ? user?.displayName : users.find((u) => u.id === who)?.displayName));
  const boardDays = buildDays(days, view === "month" ? monthStart : null, entries, externalFiltered);

  const account = user ? await getGoogleAccount(user.uid, "CALENDAR") : null;
  const mailAccount = user ? await getGoogleAccount(user.uid, "MAIL") : null;
  const connected = await listConnectedAccounts("CALENDAR");
  const icsToken = await getIcsToken();
  const host = (await headers()).get("host") ?? "localhost:3000";
  const icsUrl = `http://${host}/api/calendar.ics?token=${icsToken}`;
  const gc = googleConfig("CALENDAR");
  const gcMail = googleConfig("MAIL");

  const nav = (d: Date) => `/calendar?view=${view}&date=${format(d, "yyyy-MM-dd")}`;
  const prev = view === "month" ? subMonths(monthStart, 1) : subWeeks(weekStart, 1);
  const next = view === "month" ? addMonths(monthStart, 1) : addWeeks(weekStart, 1);
  const label =
    view === "month"
      ? format(monthStart, "MMMM yyyy", { locale: fr })
      : `${format(weekStart, "d MMM", { locale: fr })} – ${format(addDays(weekStart, 6), "d MMM yyyy", { locale: fr })}`;
  const typeOptions = Object.entries(calendarEntryTypeLabels);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">Calendrier de prospection</h1>
        <div className="flex items-center gap-2 text-sm flex-wrap">
          <div className="inline-flex rounded-md border border-black/15 overflow-hidden">
            <Link href={`/calendar?view=week&date=${format(anchor, "yyyy-MM-dd")}`} className={`px-3 py-1.5 ${view === "week" ? "bg-blue-950 text-white" : "hover:bg-slate-50"}`}>Semaine</Link>
            <Link href={`/calendar?view=month&date=${format(anchor, "yyyy-MM-dd")}`} className={`px-3 py-1.5 ${view === "month" ? "bg-blue-950 text-white" : "hover:bg-slate-50"}`}>Mois</Link>
          </div>
          <Link href={nav(prev)} className={ghostBtn}>←</Link>
          <Link href={`/calendar?view=${view}`} className={ghostBtn}>{view === "month" ? "Ce mois-ci" : "Cette semaine"}</Link>
          <span className="text-slate-600 capitalize min-w-[150px] text-center">{label}</span>
          <Link href={nav(next)} className={ghostBtn}>→</Link>
        </div>
      </div>

      {!restricted && (
        <div className="inline-flex rounded-md border border-black/15 overflow-hidden self-start text-sm">
          {[
            { key: "all", label: "Tout le monde" },
            ...(user ? [{ key: "me", label: `${user.displayName} (moi)` }] : []),
            ...users.filter((u) => u.id !== user?.uid).map((u) => ({ key: u.id, label: u.displayName })),
          ].map((t) => (
            <Link
              key={t.key}
              href={`/calendar?view=${view}&date=${format(anchor, "yyyy-MM-dd")}&who=${t.key}`}
              className={`px-3 py-1.5 ${who === t.key ? "bg-blue-950 text-white" : "hover:bg-slate-50"}`}
            >
              {t.label}
            </Link>
          ))}
        </div>
      )}

      {sp.google === "connected" && sp.purpose === "mail" && <Flash tone="ok">Compte Google pour le mail connecté. Le bouton « Ouvrir dans Gmail » est maintenant disponible dans les sessions Mail.</Flash>}
      {sp.google === "connected" && sp.purpose !== "mail" && <Flash tone="ok">Google Agenda connecté. Les call de démo, visites et autres tâches horodatées y sont maintenant envoyés automatiquement.</Flash>}
      {sp.google === "missing" && sp.purpose === "mail" && <Flash tone="warn">Renseigne GOOGLE_MAIL_CLIENT_ID et GOOGLE_MAIL_CLIENT_SECRET dans le fichier .env, puis relance le serveur (voir la marche à suivre ci-dessous).</Flash>}
      {sp.google === "missing" && sp.purpose !== "mail" && <Flash tone="warn">Renseigne GOOGLE_CLIENT_ID et GOOGLE_CLIENT_SECRET dans le fichier .env, puis relance le serveur (voir la marche à suivre ci-dessous).</Flash>}
      {sp.google === "error" && <Flash tone="error">Connexion à Google échouée : {sp.msg ?? "erreur inconnue"}.</Flash>}
      {sync.errors.map((e) => (
        <Flash key={e.ownerName} tone="error">Synchronisation Google impossible pour {e.ownerName} : {e.message}</Flash>
      ))}
      {sync.updated > 0 && <Flash tone="ok">{sync.updated} tâche(s) mise(s) à jour depuis Google Agenda.</Flash>}

      <CalendarBoard days={boardDays} mode={view} />

      {!restricted && (
        <section className="rounded-lg bg-blue-950 p-5">
          <h2 className="font-semibold text-white mb-3">Ajouter une action</h2>
          <form action={createCalendarEntry} className="flex flex-wrap gap-2 items-end">
            <CompanyPicker />
            <Field label="Assigné à" dark>
              <select name="ownerId" className={darkInput} defaultValue={user?.uid}>
                {users.map((u) => (
                  <option key={u.id} value={u.id}>{u.displayName}</option>
                ))}
              </select>
            </Field>
            <Field label="Date" dark>
              <input type="date" name="date" required defaultValue={format(new Date(), "yyyy-MM-dd")} className={darkInput} />
            </Field>
            <Field label="Heure (call de démo)" dark>
              <input type="time" name="time" defaultValue={format(new Date(), "HH:mm")} className={darkInput} />
            </Field>
            <Field label="Type" dark>
              <select name="type" className={darkInput} defaultValue="DEMO">
                {typeOptions.map(([value, l]) => (
                  <option key={value} value={value}>{l}</option>
                ))}
              </select>
            </Field>
            <Field label="Volet" dark>
              <select name="volet" className={darkInput} defaultValue="SALES">
                {voletOrder.map((v) => (
                  <option key={v} value={v}>{voletLabels[v]}</option>
                ))}
              </select>
            </Field>
            <Field label="Notes" dark>
              <input name="notes" placeholder="Optionnel" className={`${darkInput} min-w-[160px]`} />
            </Field>
            <button type="submit" className="rounded-md bg-white text-blue-950 font-semibold text-sm px-4 py-2 h-[38px] hover:bg-blue-50">Ajouter</button>
          </form>
        </section>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <details className="rounded-lg border border-black/10 bg-white p-5" open={!account}>
          <summary className="font-medium cursor-pointer flex items-center gap-2">
            Google Agenda — {user?.displayName ?? "toi"}
            {account ? (
              <span className="text-xs font-normal rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 px-2 py-0.5">Connecté</span>
            ) : (
              <span className="text-xs font-normal rounded-full bg-slate-100 text-slate-600 border border-black/10 px-2 py-0.5">Non connecté</span>
            )}
          </summary>

          {account ? (
            <div className="mt-3 flex flex-col gap-3 text-sm">
              <p>
                Chaque personne connecte son propre agenda. Compte connecté : <strong>{account.email ?? "Google"}</strong>. Les
                call de démo, visites et autres tâches à horaire précis que tu crées (ou qui te sont assignées) sont créés,
                déplacés et supprimés automatiquement dans <strong>ton</strong> agenda (rappel 30 min avant). Les modifications
                faites dans Google (heure déplacée, événement supprimé) sont reprises ici à l&apos;ouverture de cette page, et
                les autres événements de chacun s&apos;affichent en gris, avec leur nom.
              </p>
              <p className="text-xs text-slate-500">Les sessions de mail, cold call et LinkedIn n&apos;ont pas d&apos;horaire : elles ne sont pas envoyées dans Google (utilise le flux iCal ou le lien de la page Aujourd&apos;hui).</p>
              {connected.filter((c) => c.userId !== user?.uid).length > 0 && (
                <p className="text-xs text-slate-500">
                  Autres comptes connectés : {connected.filter((c) => c.userId !== user?.uid).map((c) => c.user.displayName).join(", ")}.
                </p>
              )}
              <ConfirmButton
                action={disconnectGoogle.bind(null, "CALENDAR")}
                message="Déconnecter ton Google Agenda ? Les événements déjà créés restent dans ton agenda."
                className="self-start text-sm text-red-600 hover:underline"
              >
                Déconnecter mon Google Agenda
              </ConfirmButton>
            </div>
          ) : (
            <div className="mt-3 flex flex-col gap-3 text-sm">
              {isGoogleConfigured("CALENDAR") ? (
                <>
                  <p>Identifiants Google détectés. Clique pour autoriser l&apos;accès à ton agenda.</p>
                  <a href="/api/google/connect" className={`${primaryBtn} self-start`}>Connecter Google Agenda</a>
                </>
              ) : (
                <p className="text-amber-700 bg-amber-50 border border-amber-200 rounded-md px-3 py-2">
                  Configuration requise : GOOGLE_CLIENT_ID et GOOGLE_CLIENT_SECRET sont vides dans <code>.env</code>.
                </p>
              )}
              <ol className="list-decimal pl-5 flex flex-col gap-1 text-slate-700">
                <li>Ouvre <strong>console.cloud.google.com</strong> et crée un projet (par exemple « Parcel CRM »).</li>
                <li>Menu « API et services » → « Bibliothèque » → active <strong>Google Calendar API</strong>.</li>
                <li>« Écran de consentement OAuth » : type Externe, ajoute ton adresse comme utilisateur de test.</li>
                <li>« Identifiants » → « Créer des identifiants » → <strong>ID client OAuth</strong>, type « Application Web ».</li>
                <li>URI de redirection autorisée : <code className="break-all">{gc.redirectUri}</code></li>
                <li>Copie l&apos;ID client et le code secret dans <code>.env</code> (<code>GOOGLE_CLIENT_ID</code>, <code>GOOGLE_CLIENT_SECRET</code>), relance le serveur, puis reviens ici cliquer sur « Connecter ».</li>
              </ol>
            </div>
          )}
        </details>

        <details className="rounded-lg border border-black/10 bg-white p-5" open={!mailAccount}>
          <summary className="font-medium cursor-pointer flex items-center gap-2">
            Gmail (envoi de mail) — {user?.displayName ?? "toi"}
            {mailAccount ? (
              <span className="text-xs font-normal rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 px-2 py-0.5">Connecté</span>
            ) : (
              <span className="text-xs font-normal rounded-full bg-slate-100 text-slate-600 border border-black/10 px-2 py-0.5">Non connecté</span>
            )}
          </summary>

          {mailAccount ? (
            <div className="mt-3 flex flex-col gap-3 text-sm">
              <p>
                Compte connecté pour le mail : <strong>{mailAccount.email ?? "Google"}</strong>. Ce compte peut être différent
                de ton Google Agenda ci-dessus (par exemple une adresse pro dédiée à la prospection). Dans une session Mail, le
                bouton « Ouvrir dans Gmail » ouvre un brouillon déjà rédigé (destinataire, objet, corps) dans ce compte —
                l&apos;envoi final reste toujours manuel, à toi de cliquer sur « Envoyer » dans Gmail.
              </p>
              <ConfirmButton
                action={disconnectGoogle.bind(null, "MAIL")}
                message="Déconnecter ce compte Gmail ? Le raccourci « Ouvrir dans Gmail » ne sera plus disponible."
                className="self-start text-sm text-red-600 hover:underline"
              >
                Déconnecter ce compte Gmail
              </ConfirmButton>
            </div>
          ) : (
            <div className="mt-3 flex flex-col gap-3 text-sm">
              {isGoogleConfigured("MAIL") ? (
                <>
                  <p>Connecte un compte Google (le même ou un autre que ton Agenda) pour ouvrir tes brouillons de mail directement dans ce compte Gmail.</p>
                  <a href="/api/google/connect?purpose=mail" className={`${primaryBtn} self-start`}>Connecter un compte Gmail</a>
                </>
              ) : (
                <>
                  <p className="text-amber-700 bg-amber-50 border border-amber-200 rounded-md px-3 py-2">
                    Configuration requise : ajoute <code>GOOGLE_MAIL_CLIENT_ID</code> et <code>GOOGLE_MAIL_CLIENT_SECRET</code> dans <code>.env</code>
                    (ou laisse-les vides pour réutiliser le même projet que Google Agenda ci-dessus).
                  </p>
                  <p className="text-slate-600">
                    Si tu utilises un projet Google Cloud différent (compte différent) pour ce mail :
                  </p>
                  <ol className="list-decimal pl-5 flex flex-col gap-1 text-slate-700">
                    <li>Ouvre <strong>console.cloud.google.com</strong> et crée (ou choisis) ce projet différent.</li>
                    <li>Menu « API et services » → « Bibliothèque » → active <strong>Gmail API</strong>.</li>
                    <li>« Écran de consentement OAuth » : type Externe, ajoute l&apos;adresse à connecter comme utilisateur de test.</li>
                    <li>« Identifiants » → « Créer des identifiants » → <strong>ID client OAuth</strong>, type « Application Web ».</li>
                    <li>URI de redirection autorisée : <code className="break-all">{gcMail.redirectUri}</code></li>
                    <li>Copie l&apos;ID client et le code secret dans <code>.env</code> (<code>GOOGLE_MAIL_CLIENT_ID</code>, <code>GOOGLE_MAIL_CLIENT_SECRET</code>), relance le serveur, puis reviens ici cliquer sur « Connecter ».</li>
                  </ol>
                </>
              )}
            </div>
          )}
        </details>

        <details className="rounded-lg border border-black/10 bg-white p-5">
          <summary className="font-medium cursor-pointer">Flux iCal (Apple Calendrier, Outlook, Google)</summary>
          <div className="mt-3 flex flex-col gap-2 text-sm">
            <p className="text-slate-600">
              Abonne-toi à ce lien : tes call de démo et visites (avec rappel 30 min avant) et une entrée « Session mail / cold
              call / LinkedIn » par jour s&apos;affichent dans ton agenda, mis à jour automatiquement.
            </p>
            <input readOnly value={icsUrl} className={`${input} w-full font-mono text-xs`} />
            <p className="text-xs text-slate-500">
              Ce lien est secret et pointe vers ton ordinateur : il fonctionne pour Apple Calendrier ou Outlook sur cette machine.
              Google Agenda ne peut s&apos;abonner qu&apos;à une adresse accessible sur Internet (donc après hébergement du CRM).
            </p>
          </div>
        </details>
      </div>

      {!restricted && (
      <details className="rounded-lg border border-black/10 bg-white p-5">
        <summary className="font-medium cursor-pointer">Planifier toute la semaine d&apos;un coup</summary>
        <p className="text-sm text-slate-500 mt-2">
          Choisis un statut et un nombre d&apos;entreprises : les mieux scorées (sans action déjà planifiée de ce type) sont
          réparties du lundi au dimanche de la semaine affichée, avec le nombre d&apos;actions par jour indiqué.
        </p>
        <form action={planWeek} className="flex flex-col gap-4 mt-3">
          <input type="hidden" name="weekStart" value={format(weekStart, "yyyy-MM-dd")} />
          <div className="flex flex-wrap gap-3 items-end">
            <Field label="Type">
              <select name="type" className={input} defaultValue="CALL">
                {typeOptions.map(([value, l]) => (
                  <option key={value} value={value}>{l}</option>
                ))}
              </select>
            </Field>
            <Field label="Actions par jour">
              <input type="number" name="perDay" min={1} defaultValue={5} className={`${input} w-24`} />
            </Field>
            <Field label="Début (call de démo)">
              <input type="time" name="startTime" defaultValue="09:00" className={input} />
            </Field>
            <Field label="Durée (min, démo)">
              <input type="number" name="slotMinutes" min={5} step={5} defaultValue={30} className={`${input} w-24`} />
            </Field>
          </div>
          <div className="flex flex-wrap gap-3 items-end">
            <Field label="Entreprises au statut">
              <select name="status" className={input} defaultValue="TO_CONTACT">
                {pipelineStatusOrder.map((st) => (
                  <option key={st} value={st}>{pipelineStatusLabels[st]}</option>
                ))}
              </select>
            </Field>
            <Field label="Nombre d'entreprises">
              <input type="number" name="count" min={1} max={500} defaultValue={25} className={`${input} w-28`} />
            </Field>
          </div>
          <button className={`${primaryBtn} self-start`}>Planifier</button>
        </form>
      </details>
      )}
    </div>
  );
}

function Field({ label, children, dark }: { label: string; children: React.ReactNode; dark?: boolean }) {
  return (
    <label className="flex flex-col gap-1 text-xs">
      <span className={`font-medium ${dark ? "text-blue-100" : "text-slate-700"}`}>{label}</span>
      {children}
    </label>
  );
}

function Flash({ tone, children }: { tone: "ok" | "warn" | "error"; children: React.ReactNode }) {
  const styles = {
    ok: "text-emerald-800 bg-emerald-50 border-emerald-200",
    warn: "text-amber-800 bg-amber-50 border-amber-200",
    error: "text-red-800 bg-red-50 border-red-200",
  }[tone];
  return <p className={`text-sm border rounded-md px-4 py-2 ${styles}`}>{children}</p>;
}
