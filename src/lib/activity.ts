import { format } from "date-fns";
import { fr } from "date-fns/locale";
import { Prisma, type PrismaClient } from "@/generated/prisma";
import { calendarEntryTypeLabels, companyCmsLabels, companyRelevanceLabels, leadSourceLabels } from "@/lib/labels";

/**
 * Journal d'activité automatique : chaque écriture en base sur une fiche, un contact, une tâche ou une entrée d'historique laisse une trace
 * (qui, quand, quoi, avant → après), quel que soit l'écran, l'extension ou la tâche automatique à l'origine. Branché sur le client Prisma
 * (lib/prisma) : aucune action n'a besoin d'y penser. Ne bloque jamais l'écriture d'origine : en cas de souci, la trace est perdue, pas l'action.
 *
 * Pas de doublon avec ce qui est déjà tracé ailleurs : les échanges (Interaction), les changements de statut (StatusChange) et la tâche
 * marquée « Fait » (son résultat est dans l'historique) ne sont pas recopiés.
 */
export type Change = { field: string; before: string | null; after: string | null };
type Base = PrismaClient;

const COMPANY_FIELDS: Record<string, string> = {
  name: "Nom",
  legalName: "Raison sociale",
  website: "Site",
  sector: "Secteur",
  size: "Taille",
  city: "Ville",
  address: "Adresse",
  postalCode: "Code postal",
  department: "Département",
  siren: "SIREN",
  naf: "Code NAF",
  revenue: "Chiffre d'affaires",
  netIncome: "Résultat net",
  revenueYear: "Année du CA",
  productCount: "Nombre de produits",
  avgPrice: "Panier moyen",
  monthlyVisits: "Visites par mois",
  linkedin: "LinkedIn",
  instagram: "Instagram",
  facebook: "Facebook",
  notes: "Notes internes",
  tags: "Tags",
  relevance: "Pertinence",
  cms: "Plateforme",
  source: "Source",
  score: "Score",
  assignedToId: "Responsable",
};
const CONTACT_FIELDS: Record<string, string> = {
  name: "Nom",
  role: "Poste",
  email: "Email",
  email2: "2e email",
  phone: "Téléphone",
  phone2: "2e téléphone",
  linkedin: "LinkedIn",
  isPrimary: "Contact principal",
  isDecisionMaker: "Décideur",
  stoppedChannels: "Canaux arrêtés",
};
const ENTRY_FIELDS: Record<string, string> = {
  date: "Date",
  durationMin: "Durée",
  type: "Type",
  status: "État",
  ownerId: "Responsable",
  contactId: "Contact",
  notes: "Consigne",
  title: "Titre",
  location: "Lieu",
  siteUrl: "Lien du site",
};
const CHANNEL_WORD: Record<string, string> = { EMAIL: "mails", CALL: "appels", LINKEDIN: "LinkedIn" };
const STATUS_WORD: Record<string, string> = { PLANNED: "prévue", DONE: "faite", CANCELLED: "annulée" };

// ---------- Qui ----------

async function actor(): Promise<string | null> {
  try {
    const { currentUser } = await import("@/lib/currentUser");
    return (await currentUser())?.uid ?? null;
  } catch {
    return null; // hors requête (script, tâche sans session) : le CRM tout seul
  }
}

// ---------- Mise en forme des valeurs ----------

type Names = { users: Map<string, string>; contacts: Map<string, string> };
async function names(base: Base, userIds: (string | null | undefined)[], contactIds: (string | null | undefined)[]): Promise<Names> {
  const u = [...new Set(userIds.filter((x): x is string => !!x))];
  const c = [...new Set(contactIds.filter((x): x is string => !!x))];
  const [users, contacts] = await Promise.all([
    u.length ? base.user.findMany({ where: { id: { in: u } }, select: { id: true, displayName: true } }) : [],
    c.length ? base.contact.findMany({ where: { id: { in: c } }, select: { id: true, name: true } }) : [],
  ]);
  return { users: new Map(users.map((x) => [x.id, x.displayName])), contacts: new Map(contacts.map((x) => [x.id, x.name])) };
}

const when = (d: Date) => format(d, d.getHours() || d.getMinutes() ? "EEE d MMM yyyy 'à' HH:mm" : "EEE d MMM yyyy", { locale: fr });

function show(field: string, v: unknown, n: Names): string | null {
  if (v === null || v === undefined || v === "") return null;
  if (Array.isArray(v)) return v.length ? v.map((x) => (field === "stoppedChannels" ? (CHANNEL_WORD[String(x)] ?? String(x)) : String(x))).join(", ") : null;
  if (v instanceof Date) return when(v);
  if (typeof v === "boolean") return v ? "oui" : "non";
  if (field === "assignedToId" || field === "ownerId") return n.users.get(String(v)) ?? "quelqu'un";
  if (field === "contactId") return n.contacts.get(String(v)) ?? "un contact";
  if (field === "relevance") return companyRelevanceLabels[v as keyof typeof companyRelevanceLabels] ?? String(v);
  if (field === "cms") return companyCmsLabels[v as keyof typeof companyCmsLabels] ?? String(v);
  if (field === "source") return leadSourceLabels[v as keyof typeof leadSourceLabels] ?? String(v);
  if (field === "type") return calendarEntryTypeLabels[v as keyof typeof calendarEntryTypeLabels] ?? String(v);
  if (field === "status") return STATUS_WORD[String(v)] ?? String(v);
  if (field === "durationMin") return `${v} min`;
  const s = String(v);
  return s.length > 300 ? `${s.slice(0, 300)}…` : s;
}

const same = (a: unknown, b: unknown) =>
  a instanceof Date && b instanceof Date ? a.getTime() === b.getTime() : JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

function diff(fields: Record<string, string>, before: Record<string, unknown>, after: Record<string, unknown>, n: Names, skip: string[] = []): Change[] {
  const out: Change[] = [];
  for (const [f, label] of Object.entries(fields)) {
    if (skip.includes(f) || same(before[f], after[f])) continue;
    out.push({ field: label, before: show(f, before[f], n), after: show(f, after[f], n) });
  }
  return out;
}

// ---------- Écriture ----------

export type ActivityEntry = Entry;
type Entry = { kind: "company" | "contact" | "task" | "history"; action: "create" | "update" | "delete"; companyId: string | null; entryId?: string | null; summary: string; changes?: Change[] };

async function write(base: Base, entries: Entry[]) {
  if (!entries.length) return;
  const userId = await actor();
  const ids = [...new Set(entries.map((e) => e.companyId).filter((x): x is string => !!x))];
  const companies = ids.length ? await base.company.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }) : [];
  const nameOf = new Map(companies.map((c) => [c.id, c.name]));
  await base.activity.createMany({
    data: entries.map((e) => ({
      userId,
      companyId: e.companyId && nameOf.has(e.companyId) ? e.companyId : null,
      companyName: (e.companyId && nameOf.get(e.companyId)) || null,
      entryId: e.entryId ?? null,
      kind: e.kind,
      action: e.action,
      summary: e.summary,
      changes: e.changes?.length ? (e.changes as unknown as Prisma.InputJsonValue) : Prisma.JsonNull,
    })),
  });
}

/** Traces écrites à la main par une action (ex. résumé d'une opération groupée), avec le même format que le journal automatique. */
export async function logActivity(base: Base, e: Entry | Entry[]) {
  try {
    await write(base, Array.isArray(e) ? e : [e]);
  } catch (err) {
    console.error("[activity]", (err as Error).message);
  }
}

const fieldList = (changes: Change[]) => changes.map((c) => c.field).join(", ");
const entryLabel = (e: { type: string; title?: string | null }) => calendarEntryTypeLabels[e.type as keyof typeof calendarEntryTypeLabels] ?? e.title ?? "Tâche";

function companyUpdate(before: Record<string, unknown>, after: Record<string, unknown>, n: Names): Entry | null {
  // Le statut a son propre historique (StatusChange).
  const changes = diff(COMPANY_FIELDS, before, after, n, ["status"]);
  if (!changes.length) return null;
  return { kind: "company", action: "update", companyId: String(after.id), summary: `Fiche modifiée : ${fieldList(changes)}`, changes };
}

function contactUpdate(before: Record<string, unknown>, after: Record<string, unknown>, n: Names): Entry | null {
  const changes = diff(CONTACT_FIELDS, before, after, n);
  if (!changes.length) return null;
  const stopped = changes.find((c) => c.field === "Canaux arrêtés");
  const summary =
    stopped && changes.length === 1
      ? `${after.name} : ${stopped.after ? `arrêté pour ${stopped.after}` : "repris sur tous les canaux"}`
      : `Contact ${after.name} modifié : ${fieldList(changes)}`;
  return { kind: "contact", action: "update", companyId: String(after.companyId), summary, changes };
}

function taskUpdate(before: Record<string, unknown>, after: Record<string, unknown>, n: Names): Entry | null {
  // « Fait » : le résultat est déjà dans l'historique.
  const skip = after.status === "DONE" && before.status !== "DONE" ? ["status"] : [];
  const changes = diff(ENTRY_FIELDS, before, after, n, skip);
  if (!changes.length) return null;
  const label = entryLabel(after as { type: string; title?: string | null });
  const only = (f: string) => changes.length === 1 && changes[0].field === f;
  const c0 = changes[0];
  const summary = only("Date")
    ? `${label} déplacé${label.endsWith("e") ? "e" : ""} : ${c0.before ?? "—"} → ${c0.after ?? "—"}`
    : only("État") && after.status === "CANCELLED"
      ? `${label} annulé${label.endsWith("e") ? "e" : ""}${before.date instanceof Date ? ` (prévu le ${format(before.date, "d MMM", { locale: fr })})` : ""}`
      : only("État") && after.status === "PLANNED"
        ? `${label} remis à faire`
        : only("Responsable")
          ? `${label} réassigné : ${c0.before ?? "personne"} → ${c0.after ?? "personne"}`
          : only("Contact")
            ? `${label} : contact ciblé ${c0.after ?? "aucun"}${c0.before ? ` (au lieu de ${c0.before})` : ""}`
          : `${label} modifié : ${fieldList(changes)}`;
  return { kind: "task", action: "update", companyId: (after.companyId as string | null) ?? null, entryId: String(after.id), summary, changes };
}

const taskCreated = (e: Record<string, unknown>, n: Names): Entry => ({
  kind: "task",
  action: "create",
  companyId: (e.companyId as string | null) ?? null,
  entryId: String(e.id),
  summary: `${entryLabel(e as { type: string; title?: string | null })} prévu${String(e.type) === "FOLLOW_UP" ? "e" : ""} le ${when(e.date as Date)}${e.ownerId ? ` pour ${n.users.get(String(e.ownerId)) ?? "quelqu'un"}` : ""}${e.contactId ? ` (${n.contacts.get(String(e.contactId)) ?? "contact"})` : ""}${e.notes ? ` — ${String(e.notes).slice(0, 120)}` : ""}`,
});

// ---------- Branchement sur le client Prisma ----------

const safe = async (fn: () => Promise<void>) => {
  try {
    await fn();
  } catch (err) {
    console.error("[activity]", (err as Error).message);
  }
};

export function withActivityLog(base: PrismaClient) {
  return base.$extends({
    name: "activity-log",
    query: {
      company: {
        async create({ args, query }) {
          const r = await query(args);
          await safe(async () => {
            const id = (r as { id?: string }).id;
            if (id) await write(base, [{ kind: "company", action: "create", companyId: id, summary: "Fiche créée" }]);
          });
          return r;
        },
        async update({ args, query }) {
          const before = await base.company.findUnique({ where: args.where }).catch(() => null);
          const r = await query(args);
          await safe(async () => {
            if (!before) return;
            const after = await base.company.findUnique({ where: { id: before.id } });
            if (!after) return;
            const n = await names(base, [before.assignedToId, after.assignedToId], []);
            const e = companyUpdate(before, after, n);
            if (e) await write(base, [e]);
          });
          return r;
        },
        async updateMany({ args, query }) {
          const before = await base.company.findMany({ where: args.where, take: 500 }).catch(() => []);
          const r = await query(args);
          await safe(async () => {
            if (!before.length) return;
            const after = await base.company.findMany({ where: { id: { in: before.map((b) => b.id) } } });
            const byId = new Map(after.map((a) => [a.id, a]));
            const n = await names(base, [...before.map((b) => b.assignedToId), ...after.map((a) => a.assignedToId)], []);
            await write(base, before.map((b) => (byId.get(b.id) ? companyUpdate(b, byId.get(b.id)!, n) : null)).filter((e): e is Entry => !!e));
          });
          return r;
        },
        async delete({ args, query }) {
          const before = await base.company.findUnique({ where: args.where }).catch(() => null);
          if (before) await safe(() => write(base, [{ kind: "company", action: "delete", companyId: before.id, summary: `Fiche « ${before.name} » supprimée (corbeille)` }]));
          return query(args);
        },
        async deleteMany({ args, query }) {
          const before = await base.company.findMany({ where: args.where, select: { id: true, name: true }, take: 2000 }).catch(() => []);
          if (before.length) await safe(() => write(base, before.map((b) => ({ kind: "company", action: "delete", companyId: b.id, summary: `Fiche « ${b.name} » supprimée (corbeille)` }) as Entry)));
          return query(args);
        },
      },
      contact: {
        async create({ args, query }) {
          const r = await query(args);
          await safe(async () => {
            const id = (r as { id?: string }).id;
            const c = id ? await base.contact.findUnique({ where: { id } }) : null;
            if (c) {
              const detail = [c.role, c.email, c.phone, c.linkedin ? "LinkedIn" : null].filter(Boolean).join(" · ");
              await write(base, [{ kind: "contact", action: "create", companyId: c.companyId, summary: `Contact ajouté : ${c.name}${detail ? ` (${detail})` : ""}` }]);
            }
          });
          return r;
        },
        async createMany({ args, query }) {
          const r = await query(args);
          await safe(async () => {
            const rows = (Array.isArray(args.data) ? args.data : [args.data]) as { companyId?: string; name?: string }[];
            const byCompany = new Map<string, string[]>();
            for (const row of rows) if (row.companyId) byCompany.set(row.companyId, [...(byCompany.get(row.companyId) ?? []), row.name ?? "contact"]);
            await write(base, [...byCompany].map(([companyId, list]) => ({ kind: "contact", action: "create", companyId, summary: `${list.length} contact(s) ajouté(s) : ${list.slice(0, 8).join(", ")}${list.length > 8 ? "…" : ""}` }) as Entry));
          });
          return r;
        },
        async update({ args, query }) {
          const before = await base.contact.findUnique({ where: args.where }).catch(() => null);
          const r = await query(args);
          await safe(async () => {
            if (!before) return;
            const after = await base.contact.findUnique({ where: { id: before.id } });
            if (!after) return;
            const e = contactUpdate(before, after, { users: new Map(), contacts: new Map() });
            if (e) await write(base, [e]);
          });
          return r;
        },
        async updateMany({ args, query }) {
          const before = await base.contact.findMany({ where: args.where, take: 500 }).catch(() => []);
          const r = await query(args);
          await safe(async () => {
            if (!before.length) return;
            const after = new Map((await base.contact.findMany({ where: { id: { in: before.map((b) => b.id) } } })).map((a) => [a.id, a]));
            const none = { users: new Map(), contacts: new Map() };
            await write(base, before.map((b) => (after.get(b.id) ? contactUpdate(b, after.get(b.id)!, none) : null)).filter((e): e is Entry => !!e));
          });
          return r;
        },
        async delete({ args, query }) {
          const before = await base.contact.findUnique({ where: args.where }).catch(() => null);
          const r = await query(args);
          if (before) await safe(() => write(base, [{ kind: "contact", action: "delete", companyId: before.companyId, summary: `Contact supprimé : ${before.name}${before.email ? ` (${before.email})` : ""}` }]));
          return r;
        },
      },
      calendarEntry: {
        async create({ args, query }) {
          const r = await query(args);
          await safe(async () => {
            const id = (r as { id?: string }).id;
            const e = id ? await base.calendarEntry.findUnique({ where: { id } }) : null;
            if (!e) return;
            const n = await names(base, [e.ownerId], [e.contactId]);
            await write(base, [taskCreated(e, n)]);
          });
          return r;
        },
        async update({ args, query }) {
          const before = await base.calendarEntry.findUnique({ where: args.where, include: { participants: { select: { displayName: true } } } }).catch(() => null);
          const r = await query(args);
          await safe(async () => {
            if (!before) return;
            const after = await base.calendarEntry.findUnique({ where: { id: before.id }, include: { participants: { select: { displayName: true } } } });
            if (!after) return;
            const n = await names(base, [before.ownerId, after.ownerId], [before.contactId, after.contactId]);
            const e = taskUpdate(before, after, n);
            const was = before.participants.map((p) => p.displayName).sort().join(", ");
            const now = after.participants.map((p) => p.displayName).sort().join(", ");
            const extra: Entry[] =
              was !== now
                ? [{ kind: "task", action: "update", companyId: after.companyId, entryId: after.id, summary: `${entryLabel(after)} : avec ${now || "personne d'autre"}`, changes: [{ field: "Avec aussi", before: was || null, after: now || null }] }]
                : [];
            await write(base, [...(e ? [e] : []), ...extra]);
          });
          return r;
        },
        async updateMany({ args, query }) {
          const before = await base.calendarEntry.findMany({ where: args.where, take: 1000 }).catch(() => []);
          const r = await query(args);
          await safe(async () => {
            if (!before.length) return;
            const after = new Map((await base.calendarEntry.findMany({ where: { id: { in: before.map((b) => b.id) } } })).map((a) => [a.id, a]));
            const n = await names(base, [...before.map((b) => b.ownerId), ...[...after.values()].map((a) => a.ownerId)], [...before.map((b) => b.contactId)]);
            const entries = before.map((b) => (after.get(b.id) ? taskUpdate(b, after.get(b.id)!, n) : null)).filter((e): e is Entry => !!e);
            // Report en masse (plafond de la journée, retour de congé…) : une ligne par entreprise et par type de changement, pas une par tâche.
            const grouped = new Map<string, Entry & { count: number }>();
            for (const e of entries) {
              const k = `${e.companyId}|${e.summary.replace(/ :.*/, "")}`;
              const g = grouped.get(k);
              if (g) g.count++;
              else grouped.set(k, { ...e, count: 1 });
            }
            await write(base, [...grouped.values()].map(({ count, ...e }) => (count > 1 ? { ...e, entryId: null, summary: `${e.summary} (+${count - 1} autre${count > 2 ? "s" : ""})` } : e)));
          });
          return r;
        },
        async delete({ args, query }) {
          const before = await base.calendarEntry.findUnique({ where: args.where }).catch(() => null);
          const r = await query(args);
          if (before) await safe(() => write(base, [{ kind: "task", action: "delete", companyId: before.companyId, summary: `${entryLabel(before)} du ${when(before.date)} supprimé${before.type === "VISIT" || before.type === "FOLLOW_UP" ? "e" : ""}` }]));
          return r;
        },
      },
      interaction: {
        async delete({ args, query }) {
          const before = await base.interaction.findUnique({ where: args.where }).catch(() => null);
          const r = await query(args);
          if (before)
            await safe(() =>
              write(base, [
                {
                  kind: "history",
                  action: "delete",
                  companyId: before.companyId,
                  summary: `Entrée d'historique supprimée (${format(before.date, "d MMM yyyy", { locale: fr })}${before.authorName ? `, ${before.authorName}` : ""})`,
                  changes: [{ field: "Contenu", before: before.content.slice(0, 500), after: null }],
                },
              ])
            );
          return r;
        },
      },
    },
  });
}
