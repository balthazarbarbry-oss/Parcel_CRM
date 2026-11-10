"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { createCompany } from "@/app/actions";
import { CompanyFields, emptyCompanyValues, type CompanyFieldKey, type CompanyValues } from "@/components/CompanyFields";
import { companyCmsLabels, companyCmsOrder, companyRelevanceLabels, companyRelevanceOrder, leadSourceLabels, leadSourceOrder, STAGE_STATUSES, pipelineStatusLabels } from "@/lib/labels";
import type { LookupResponse } from "@/app/api/company-lookup/route";
import type { CompanyCms } from "@/generated/prisma";

type Step = { state: "idle" | "loading" | "ok" | "error"; message?: string; warnings?: string[] };

const input = "w-full rounded-lg border border-black/15 bg-white px-3 py-2 text-sm outline-none transition-colors focus:border-blue-500 focus:ring-2 focus:ring-blue-100";
const label = "flex flex-col gap-1 text-xs";
const labelText = "font-medium text-slate-600";
const card = "rounded-xl border border-black/10 bg-white p-5 sm:p-6 flex flex-col gap-4 shadow-sm";

const euros = (n: number) => `${n.toLocaleString("fr-FR", { maximumFractionDigits: 2 })} €`;

/** Création d'une fiche : remplissage automatique (lien Pappers, site web) puis tous les champs modifiables à la main. */
export function NewCompanyForm({ users, meId, sectors, groups }: { users: { id: string; displayName: string }[]; meId: string | null; sectors: string[]; groups: string[] }) {
  const [values, setValues] = useState<CompanyValues>(emptyCompanyValues());
  const [auto, setAuto] = useState<Set<string>>(new Set());
  const valuesRef = useRef(values);
  const autoRef = useRef(auto);
  const [pappers, setPappers] = useState("");
  const [pStep, setPStep] = useState<Step>({ state: "idle" });
  const [sStep, setSStep] = useState<Step>({ state: "idle" });
  const lastSite = useRef("");
  const [existing, setExisting] = useState<LookupResponse["existing"]>([]);
  const [people, setPeople] = useState<LookupResponse["people"]>([]);
  const [cms, setCmsState] = useState<string>("");
  const [cmsIsAuto, setCmsIsAuto] = useState(false);
  const cmsRef = useRef({ value: "", auto: false });
  const setCms = (value: string, isAuto: boolean) => {
    cmsRef.current = { value, auto: isAuto };
    setCmsState(value);
    setCmsIsAuto(isAuto);
  };
  const [contact, setContact] = useState({ name: "", role: "" });

  function commit(nextValues: CompanyValues, nextAuto: Set<string>) {
    valuesRef.current = nextValues;
    autoRef.current = nextAuto;
    setValues(nextValues);
    setAuto(nextAuto);
  }

  /** Ce que l'utilisateur a saisi n'est jamais écrasé : on ne remplit que les champs vides ou déjà remplis automatiquement. */
  function applyPatch(patch: Record<string, string>) {
    const next = { ...valuesRef.current };
    const nextAuto = new Set(autoRef.current);
    let filled = 0;
    for (const [k, v] of Object.entries(patch)) {
      if (!(k in next) || !v) continue;
      const key = k as CompanyFieldKey;
      if (next[key] === "" || nextAuto.has(key)) {
        if (next[key] !== v) filled++;
        next[key] = v;
        nextAuto.add(key);
      }
    }
    commit(next, nextAuto);
    return filled;
  }

  function onManualChange(key: CompanyFieldKey, value: string) {
    const nextAuto = new Set(autoRef.current);
    nextAuto.delete(key);
    commit({ ...valuesRef.current, [key]: value }, nextAuto);
  }

  async function lookup(payload: { pappers?: string; website?: string }): Promise<LookupResponse | null> {
    try {
      const res = await fetch("/api/company-lookup", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });
      return (await res.json()) as LookupResponse;
    } catch {
      return null;
    }
  }

  function noteExisting(found: LookupResponse["existing"]) {
    setExisting((prev) => [...prev, ...found.filter((f) => !prev.some((p) => p.id === f.id))]);
  }

  async function runPappers(raw = pappers) {
    const value = raw.trim();
    if (!value) return;
    setPStep({ state: "loading", message: "Recherche dans l'annuaire officiel des entreprises…" });
    const r = await lookup({ pappers: value });
    if (!r) return setPStep({ state: "error", message: "Connexion impossible : réessaie dans un instant." });
    if (!r.ok) return setPStep({ state: "error", message: r.errors.join(" ") || "Entreprise introuvable." });
    const n = applyPatch(r.company);
    setPeople(r.people);
    if (r.people[0] && !contact.name) setContact({ name: r.people[0].name, role: r.people[0].role });
    noteExisting(r.existing);
    setPStep({
      state: "ok",
      message: `${r.company.name ?? "Entreprise"} trouvée (SIREN ${r.company.siren ?? ""}) : ${n} champ${n > 1 ? "s" : ""} rempli${n > 1 ? "s" : ""}${r.people[0] ? ` · dirigeant : ${r.people[0].name}` : ""}.`,
    });
  }

  async function runSite(raw = valuesRef.current.website) {
    const value = raw.trim();
    if (!value) return;
    lastSite.current = value;
    setSStep({ state: "loading", message: "Analyse du site : CMS, réseaux, catalogue (quelques secondes)…" });
    const r = await lookup({ website: value });
    if (!r) return setSStep({ state: "error", message: "Connexion impossible : réessaie dans un instant." });
    if (!r.ok) return setSStep({ state: "error", message: r.errors.join(" ") || "Site illisible." });
    // Le nom de la société (annuaire) reste prioritaire s'il est déjà rempli : applyPatch n'écrase que le vide ou l'automatique.
    const n = applyPatch(r.company);
    if (r.site?.suggestedName && valuesRef.current.name === "") applyPatch({ name: r.site.suggestedName });
    if (r.site?.cms && (cmsRef.current.value === "" || cmsRef.current.auto)) setCms(r.site.cms, true);
    noteExisting(r.existing);
    const parts = [
      r.site?.cmsLabel ? `${r.site.cmsLabel} détecté` : "CMS non reconnu",
      r.site?.productCount != null ? `${r.site.productCount.toLocaleString("fr-FR")} produits` : null,
      r.site?.avgPrice != null ? `prix moyen ${euros(r.site.avgPrice)}` : null,
    ].filter(Boolean);
    setSStep({ state: "ok", message: `${parts.join(" · ")} (${n} champ${n > 1 ? "s" : ""} rempli${n > 1 ? "s" : ""}).`, warnings: r.site?.notes ?? [] });
  }

  const stepView = (step: Step) =>
    step.state === "idle" ? null : (
      <div
        className={`text-sm rounded-lg px-3 py-2 border ${
          step.state === "loading" ? "border-violet-200 bg-white text-violet-900" : step.state === "ok" ? "border-emerald-200 bg-emerald-50 text-emerald-900" : "border-red-200 bg-red-50 text-red-800"
        }`}
      >
        {step.state === "loading" && <span className="inline-block animate-pulse">… </span>}
        {step.state === "ok" && "✓ "}
        {step.state === "error" && "✗ "}
        {step.message}
        {step.warnings?.map((w) => (
          <p key={w} className="text-xs text-amber-700 mt-1">{w}</p>
        ))}
      </div>
    );

  return (
    <form action={createCompany} className="flex flex-col gap-5">
      <section className="rounded-xl border-2 border-violet-200 bg-violet-50/60 p-5 sm:p-6 flex flex-col gap-4">
        <div>
          <h2 className="font-semibold text-violet-950">Remplissage automatique</h2>
          <p className="text-sm text-slate-600 mt-1">
            Colle le <strong>lien Pappers</strong> (ou le SIREN) : identité, adresse, effectif, chiffre d&apos;affaires et dirigeant se remplissent avec les données officielles.
            Colle ensuite le <strong>site web</strong> : le CMS, les réseaux sociaux et le catalogue (nombre de produits, prix moyen) sont analysés. Tout reste modifiable.
          </p>
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="flex flex-col gap-2">
            <label className={label}>
              <span className={labelText}>Lien Pappers ou SIREN</span>
              <span className="flex gap-2">
                <input
                  value={pappers}
                  onChange={(e) => setPappers(e.target.value)}
                  onPaste={(e) => {
                    const text = e.clipboardData.getData("text");
                    setPappers(text);
                    void runPappers(text);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      void runPappers();
                    }
                  }}
                  placeholder="https://www.pappers.fr/entreprise/nom-123456789"
                  className={input}
                />
                <button type="button" onClick={() => void runPappers()} className="shrink-0 rounded-lg bg-brand text-on-brand text-sm font-semibold px-4 hover:bg-brand-strong">
                  Remplir
                </button>
              </span>
            </label>
            {stepView(pStep)}
          </div>
          <div className="flex flex-col gap-2">
            <label className={label}>
              <span className={`${labelText} flex items-center gap-1.5`}>
                Site web
                {auto.has("website") && values.website && <span className="rounded-full bg-violet-100 text-violet-700 px-1.5 py-px text-[10px] font-semibold">auto</span>}
              </span>
              <span className="flex gap-2">
                <input
                  name="website"
                  inputMode="url"
                  value={values.website}
                  onChange={(e) => onManualChange("website", e.target.value)}
                  onPaste={(e) => {
                    const text = e.clipboardData.getData("text").trim();
                    onManualChange("website", text);
                    e.preventDefault();
                    void runSite(text);
                  }}
                  onBlur={() => {
                    const v = valuesRef.current.website.trim();
                    if (v && v !== lastSite.current) void runSite(v);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      void runSite();
                    }
                  }}
                  placeholder="https://www.mon-client.fr"
                  className={`${input} ${auto.has("website") && values.website ? "border-violet-300 bg-violet-50/50" : ""}`}
                />
                <button type="button" onClick={() => void runSite()} className="shrink-0 rounded-lg bg-brand text-on-brand text-sm font-semibold px-4 hover:bg-brand-strong">
                  Analyser
                </button>
              </span>
            </label>
            {stepView(sStep)}
          </div>
        </div>
        {existing.length > 0 && (
          <p className="text-sm rounded-lg border border-amber-300 bg-amber-50 text-amber-900 px-3 py-2">
            Cette entreprise existe peut-être déjà :{" "}
            {existing.map((e, i) => (
              <span key={e.id}>
                {i > 0 && ", "}
                <Link href={`/companies/${e.id}`} target="_blank" className="font-semibold underline">
                  {e.name}
                </Link>{" "}
                ({e.reason})
              </span>
            ))}
            .
          </p>
        )}
      </section>

      <section className={card}>
        <h2 className="font-semibold">Informations de l&apos;entreprise</h2>
        <CompanyFields values={values} onChange={onManualChange} auto={auto} hidden={["website"]} sectors={sectors} />
      </section>

      <section className={card}>
        <h2 className="font-semibold">Premier contact</h2>
        {people.length > 1 && (
          <div className="flex flex-wrap gap-2 text-xs">
            <span className="text-slate-500 self-center">Dirigeants trouvés :</span>
            {people.slice(0, 6).map((p) => (
              <button
                key={`${p.name}-${p.role}`}
                type="button"
                onClick={() => setContact({ name: p.name, role: p.role })}
                className="rounded-full border border-violet-300 bg-violet-50 text-violet-900 px-2.5 py-1 hover:bg-violet-100"
              >
                {p.name}
                {p.role ? ` · ${p.role}` : ""}
              </button>
            ))}
          </div>
        )}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className={label}>
            <span className={labelText}>Nom du contact</span>
            <input name="contactName" value={contact.name} onChange={(e) => setContact((c) => ({ ...c, name: e.target.value }))} className={input} />
          </label>
          <label className={label}>
            <span className={labelText}>Fonction</span>
            <input name="contactRole" value={contact.role} onChange={(e) => setContact((c) => ({ ...c, role: e.target.value }))} className={input} />
          </label>
          <label className={label}>
            <span className={labelText}>Email</span>
            <input name="contactEmail" type="email" className={input} />
          </label>
          <label className={label}>
            <span className={labelText}>Téléphone</span>
            <input name="contactPhone" className={input} />
          </label>
          <label className={label}>
            <span className={labelText}>2e téléphone (mobile…)</span>
            <input name="contactPhone2" className={input} />
          </label>
          <label className={label}>
            <span className={labelText}>Profil LinkedIn</span>
            <input name="contactLinkedin" placeholder="https://www.linkedin.com/in/…" className={input} />
          </label>
          <label className="flex items-center gap-2 text-sm sm:col-span-2">
            <input type="checkbox" name="contactDecisionMaker" />
            Décideur (un « pas intéressé » de sa part passe l&apos;entreprise en Perdu)
          </label>
        </div>
        <p className="text-xs text-slate-500">D&apos;autres contacts pourront être ajoutés depuis la fiche.</p>
      </section>

      <section className={card}>
        <h2 className="font-semibold">Suivi</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className={label}>
            <span className={labelText}>Statut initial</span>
            <select name="status" defaultValue="TO_CONTACT" className={input}>
              <option value="TO_CONTACT">Prospect (à contacter / à appeler selon email et numéro)</option>
              {STAGE_STATUSES.map((s) => (
                <option key={s} value={s}>{pipelineStatusLabels[s]}</option>
              ))}
            </select>
          </label>
          <label className={label}>
            <span className={labelText}>Pertinence Parcel</span>
            <select name="relevance" defaultValue="" className={input}>
              <option value="">Non évaluée</option>
              {companyRelevanceOrder.map((r) => (
                <option key={r} value={r}>{companyRelevanceLabels[r]}</option>
              ))}
            </select>
          </label>
          <label className={label}>
            <span className={labelText}>Source</span>
            <select name="source" defaultValue="MANUAL" className={input}>
              {leadSourceOrder.map((s) => (
                <option key={s} value={s}>{leadSourceLabels[s]}</option>
              ))}
            </select>
          </label>
          <label className={label}>
            <span className={`${labelText} flex items-center gap-1.5`}>
              CMS e-commerce
              {cmsIsAuto && cms && <span className="rounded-full bg-violet-100 text-violet-700 px-1.5 py-px text-[10px] font-semibold">auto</span>}
            </span>
            <select
              name="cms"
              value={cms}
              onChange={(e) => setCms(e.target.value, false)}
              className={`${input} ${cmsIsAuto && cms ? "border-violet-300 bg-violet-50/50" : ""}`}
            >
              <option value="">Non renseigné</option>
              {companyCmsOrder.map((c: CompanyCms) => (
                <option key={c} value={c}>{companyCmsLabels[c]}</option>
              ))}
            </select>
          </label>
          <label className={label}>
            <span className={labelText}>Assigné à</span>
            <select name="assignedToId" defaultValue={meId ?? ""} className={input}>
              <option value="">Non assigné</option>
              {users.map((u) => (
                <option key={u.id} value={u.id}>{u.displayName}</option>
              ))}
            </select>
          </label>
          <label className={`${label} sm:col-span-2`}>
            <span className={labelText}>Groupe (facultatif)</span>
            <input name="groupName" list="company-groups" autoComplete="off" placeholder="Groupe existant, ou nom d'un nouveau groupe" className={input} />
            <datalist id="company-groups">
              {groups.map((g) => (
                <option key={g} value={g} />
              ))}
            </datalist>
          </label>
          <label className={`${label} sm:col-span-2`}>
            <span className={labelText}>Tags (séparés par des virgules)</span>
            <input name="tags" placeholder="ex. salon-2026, shopify-plus" className={input} />
          </label>
        </div>
      </section>

      <div className="flex items-center gap-3">
        <button type="submit" className="rounded-lg bg-brand text-on-brand text-sm font-semibold px-6 py-2.5 hover:bg-brand-strong transition-colors">
          Créer l&apos;entreprise
        </button>
        <Link href="/companies" className="text-sm text-slate-600 hover:underline">
          Annuler
        </Link>
      </div>
    </form>
  );
}
