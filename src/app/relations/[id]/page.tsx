import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft, Trash2 } from "lucide-react";
import { format, formatDistanceToNowStrict, isToday } from "date-fns";
import { fr } from "date-fns/locale";
import { prisma } from "@/lib/prisma";
import { currentUser } from "@/lib/currentUser";
import { deleteRelation, logRelationExchange, updateRelation } from "@/app/actions";
import { RelationFields } from "@/components/RelationFields";
import { ConfirmButton } from "@/components/ConfirmButton";
import { CopyButton } from "@/components/CopyButton";
import { LinkedText } from "@/components/LinkedText";
import { LinkedinIcon, MailIcon, PhoneIcon, WhatsappIcon } from "@/components/ChannelIcons";
import { whatsappUrl } from "@/lib/contactPlan";
import { cleanHref, formatPhone } from "@/lib/format";
import { btn, card, field, pageTitle, pill, sectionTitle, textarea } from "@/lib/ui";

export const dynamic = "force-dynamic";

const NEXT_IN = [
  { days: 14, label: "dans 2 semaines" },
  { days: 30, label: "dans 1 mois" },
  { days: 90, label: "dans 3 mois" },
  { days: 180, label: "dans 6 mois" },
];

export default async function RelationPage({ params }: { params: Promise<{ id: string }> }) {
  const me = await currentUser();
  const r = await prisma.relation.findFirst({ where: { id: (await params).id, ownerId: me?.uid ?? "" } });
  if (!r) notFound();
  const log = (Array.isArray(r.log) ? r.log : []) as { at: string; text: string }[];
  const wa = whatsappUrl(r.phone);

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-5">
      <Link href="/relations" className="flex items-center gap-1 text-sm text-slate-500 hover:text-slate-900">
        <ChevronLeft className="h-4 w-4" /> Relations
      </Link>

      <header className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className={pageTitle}>{r.name}</h1>
          {r.kind && <span className={`${pill} bg-slate-100 text-slate-700`}>{r.kind}</span>}
        </div>
        {(r.role || r.company) && <p className="text-sm text-slate-600">{[r.role, r.company].filter(Boolean).join(" · ")}</p>}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
          {r.phone && (
            <span className="flex items-center gap-1">
              <a href={`tel:${r.phone.replace(/\s/g, "")}`} className="flex items-center gap-1.5 font-medium text-slate-800 hover:underline">
                <PhoneIcon className="h-4 w-4" /> {formatPhone(r.phone)}
              </a>
              <CopyButton value={r.phone} compact label="le numéro" />
              {wa && (
                <a href={wa} target="_blank" rel="noreferrer" title="WhatsApp" className="rounded-md p-1 text-slate-500 hover:bg-slate-100 hover:text-emerald-700">
                  <WhatsappIcon className="h-4 w-4" />
                </a>
              )}
            </span>
          )}
          {r.email && (
            <span className="flex items-center gap-1">
              <a href={`mailto:${r.email}`} className="flex items-center gap-1.5 font-medium text-slate-800 hover:underline">
                <MailIcon className="h-4 w-4" /> {r.email}
              </a>
              <CopyButton value={r.email} compact label="l'email" />
            </span>
          )}
          {r.linkedin && (
            <a href={cleanHref(r.linkedin)} target="_blank" rel="noreferrer" className="flex items-center gap-1.5 font-medium text-slate-800 hover:underline">
              <LinkedinIcon className="h-4 w-4" /> LinkedIn
            </a>
          )}
        </div>
        <p className="text-sm text-slate-500">
          {r.lastContactAt ? `Dernier échange ${isToday(r.lastContactAt) ? "aujourd'hui" : `il y a ${formatDistanceToNowStrict(r.lastContactAt, { locale: fr })}`}` : "Aucun échange noté"}
          {r.nextContactAt && ` · prochain contact le ${format(r.nextContactAt, "EEEE d MMMM", { locale: fr })}`}
        </p>
      </header>

      <section className={`${card} flex flex-col gap-3 p-4`}>
        <h2 className={sectionTitle}>Noter un échange</h2>
        <form action={logRelationExchange.bind(null, r.id)} className="flex flex-col gap-3">
          <textarea name="text" rows={3} placeholder="Café, appel, message… ce qu'on s'est dit, ce qu'il faut retenir" className={textarea} />
          <div className="flex flex-wrap items-center gap-2">
            <label className="text-sm text-slate-600" htmlFor="nextIn">
              Reprendre des nouvelles
            </label>
            <select id="nextIn" name="nextIn" defaultValue="30" className={field}>
              <option value="0">sans changer la date</option>
              {NEXT_IN.map((n) => (
                <option key={n.days} value={n.days}>
                  {n.label}
                </option>
              ))}
            </select>
            <button className={`${btn("primary")} ml-auto`}>Enregistrer</button>
          </div>
        </form>
        {log.length > 0 && (
          <ol className="flex flex-col gap-3 border-t border-slate-100 pt-3">
            {log.map((e, i) => (
              <li key={i} className="flex flex-col gap-0.5">
                <span className="text-xs font-semibold text-slate-500">{format(new Date(e.at), "EEEE d MMMM yyyy", { locale: fr })}</span>
                <p className="whitespace-pre-line text-sm text-slate-800">
                  <LinkedText text={e.text} />
                </p>
              </li>
            ))}
          </ol>
        )}
      </section>

      <section className={`${card} flex flex-col gap-3 p-4`}>
        <h2 className={sectionTitle}>Fiche</h2>
        <form action={updateRelation.bind(null, r.id)} className="flex flex-col gap-3">
          <RelationFields relation={r} />
          <button className={`${btn("primary")} self-end`}>Enregistrer</button>
        </form>
      </section>

      <ConfirmButton action={deleteRelation.bind(null, r.id)} message={`Supprimer la fiche de ${r.name} et son journal ?`} className={`${btn("danger", "sm")} self-start`}>
        <Trash2 className="h-4 w-4" /> Supprimer la fiche
      </ConfirmButton>
    </div>
  );
}
