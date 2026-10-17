"use client";

/** Tous les champs d'une fiche entreprise, avec libellés : utilisés par la modification (fiche) et la création. */
export const COMPANY_TEXT_FIELDS = [
  "name", "legalName", "siren", "naf", "sector", "size",
  "website", "linkedin", "instagram", "facebook", "demoUrl",
  "address", "postalCode", "city",
  "revenue", "revenueYear", "productCount", "avgPrice", "monthlyVisits", "score",
  "notes",
] as const;
export type CompanyFieldKey = (typeof COMPANY_TEXT_FIELDS)[number];
export type CompanyValues = Record<CompanyFieldKey, string>;

export const emptyCompanyValues = (): CompanyValues => Object.fromEntries(COMPANY_TEXT_FIELDS.map((k) => [k, ""])) as CompanyValues;

const inputClass = "w-full rounded-lg border border-black/15 bg-white px-3 py-2 text-sm outline-none transition-colors focus:border-blue-500 focus:ring-2 focus:ring-blue-100";
const autoClass = "border-violet-300 bg-violet-50/50";

function Field({
  label,
  name,
  values,
  onChange,
  auto,
  type = "text",
  placeholder,
  required,
  span,
  inputMode,
}: {
  label: string;
  name: CompanyFieldKey;
  values: CompanyValues;
  onChange: (key: CompanyFieldKey, value: string) => void;
  auto?: Set<string>;
  type?: string;
  placeholder?: string;
  required?: boolean;
  span?: boolean;
  inputMode?: "numeric" | "decimal" | "url";
}) {
  const filledByAuto = auto?.has(name) && values[name] !== "";
  return (
    <label className={`flex flex-col gap-1 text-xs ${span ? "sm:col-span-2" : ""}`}>
      <span className="font-medium text-slate-600 flex items-center gap-1.5">
        {label}
        {required && <span className="text-red-500">*</span>}
        {filledByAuto && <span className="rounded-full bg-violet-100 text-violet-700 px-1.5 py-px text-[10px] font-semibold">auto</span>}
      </span>
      <input
        name={name}
        type={type}
        inputMode={inputMode}
        required={required}
        value={values[name]}
        placeholder={placeholder}
        onChange={(e) => onChange(name, e.target.value)}
        className={`${inputClass} ${filledByAuto ? autoClass : ""}`}
      />
    </label>
  );
}

/** Secteur : menu déroulant de la liste standard (pas de saisie libre, donc pas de doublons). Une valeur ancienne hors liste reste visible, à standardiser. */
function SectorField({
  values,
  onChange,
  auto,
  options,
}: {
  values: CompanyValues;
  onChange: (key: CompanyFieldKey, value: string) => void;
  auto?: Set<string>;
  options: string[];
}) {
  const value = values.sector;
  const filledByAuto = auto?.has("sector") && value !== "";
  return (
    <label className="flex flex-col gap-1 text-xs">
      <span className="font-medium text-slate-600 flex items-center gap-1.5">
        Secteur
        {filledByAuto && <span className="rounded-full bg-violet-100 text-violet-700 px-1.5 py-px text-[10px] font-semibold">auto</span>}
      </span>
      <select name="sector" value={value} onChange={(e) => onChange("sector", e.target.value)} className={`${inputClass} ${filledByAuto ? autoClass : ""}`}>
        <option value="">— Choisir un secteur —</option>
        {options.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
        {value && !options.includes(value) && <option value={value}>{value} (à standardiser)</option>}
      </select>
    </label>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="text-[11px] font-bold uppercase tracking-wide text-slate-400 mb-1">{title}</legend>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">{children}</div>
    </fieldset>
  );
}

export function CompanyFields({
  values,
  onChange,
  auto,
  hidden = [],
  sectors,
}: {
  values: CompanyValues;
  onChange: (key: CompanyFieldKey, value: string) => void;
  auto?: Set<string>;
  /** Champs affichés ailleurs dans la page (ex. le site web dans le bloc de remplissage automatique). */
  hidden?: CompanyFieldKey[];
  /** Liste des secteurs standardisés : le secteur devient un menu déroulant (sinon, champ libre). */
  sectors?: string[];
}) {
  const f = { values, onChange, auto };
  const show = (k: CompanyFieldKey) => !hidden.includes(k);
  return (
    <div className="flex flex-col gap-6">
      <Group title="Identité">
        <Field label="Nom de l'entreprise" name="name" required span {...f} />
        <Field label="Raison sociale" name="legalName" {...f} />
        <Field label="SIREN" name="siren" inputMode="numeric" placeholder="9 chiffres" {...f} />
        <Field label="Code NAF" name="naf" placeholder="ex. 47.91B" {...f} />
        {sectors ? <SectorField values={values} onChange={onChange} auto={auto} options={sectors} /> : <Field label="Secteur" name="sector" placeholder="ex. Mode, Sport & outdoor" {...f} />}
        <Field label="Effectif" name="size" placeholder="ex. 10-19 · PME" {...f} />
      </Group>
      <Group title="Site et réseaux">
        {show("website") && <Field label="Site web" name="website" inputMode="url" placeholder="https://" span {...f} />}
        <Field label="LinkedIn" name="linkedin" placeholder="https://www.linkedin.com/company/…" {...f} />
        <Field label="Instagram" name="instagram" placeholder="https://www.instagram.com/…" {...f} />
        <Field label="Facebook" name="facebook" placeholder="https://www.facebook.com/…" {...f} />
        <Field label="Lien démo (Parcel sur leur catalogue)" name="demoUrl" inputMode="url" placeholder="https://… (variable [Lien démo] des mails)" span {...f} />
      </Group>
      <Group title="Adresse">
        <Field label="Adresse" name="address" span {...f} />
        <Field label="Code postal" name="postalCode" inputMode="numeric" {...f} />
        <Field label="Ville" name="city" {...f} />
      </Group>
      <Group title="Chiffres clés">
        <Field label="Chiffre d'affaires (€)" name="revenue" inputMode="decimal" {...f} />
        <Field label="Année du chiffre d'affaires" name="revenueYear" inputMode="numeric" placeholder="ex. 2024" {...f} />
        <Field label="Nombre de produits" name="productCount" inputMode="numeric" {...f} />
        <Field label="Prix moyen (€)" name="avgPrice" inputMode="decimal" {...f} />
        <Field label="Visites par mois" name="monthlyVisits" inputMode="numeric" {...f} />
        <Field label="Score (0 à 100)" name="score" inputMode="numeric" {...f} />
      </Group>
      <label className="flex flex-col gap-1 text-xs">
        <span className="font-medium text-slate-600">Notes générales</span>
        <textarea
          name="notes"
          rows={3}
          value={values.notes}
          onChange={(e) => onChange("notes", e.target.value)}
          className={inputClass}
        />
      </label>
    </div>
  );
}
