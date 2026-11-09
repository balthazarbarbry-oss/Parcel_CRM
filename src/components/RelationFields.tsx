import { format } from "date-fns";
import type { Relation } from "@/generated/prisma";
import { RELATION_CIRCLES } from "@/lib/labels";
import { field, fieldLabel, textarea } from "@/lib/ui";

const KINDS = ["Ami", "Famille", "Ancien collègue", "Investisseur", "Mentor", "Partenaire", "Apporteur d'affaires"];

/** Champs d'une relation proche (création et fiche). */
export function RelationFields({ relation }: { relation?: Relation }) {
  const input = (name: keyof Relation, label: string, type = "text", placeholder?: string) => (
    <label className="flex flex-col gap-1">
      <span className={fieldLabel}>{label}</span>
      <input
        name={name}
        type={type}
        placeholder={placeholder}
        required={name === "name"}
        list={name === "kind" ? "relation-kinds" : undefined}
        defaultValue={(relation?.[name] as string | null) ?? ""}
        className={field}
      />
    </label>
  );
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      {input("name", "Nom", "text", "Prénom Nom")}
      {input("kind", "Lien", "text", "Ami, ancien collègue, investisseur…")}
      <datalist id="relation-kinds">
        {KINDS.map((k) => (
          <option key={k} value={k} />
        ))}
      </datalist>
      <label className="flex flex-col gap-1">
        <span className={fieldLabel}>Cercle</span>
        <select name="circle" defaultValue={relation?.circle ?? ""} className={field}>
          <option value="">Autres</option>
          {RELATION_CIRCLES.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </select>
      </label>
      {input("company", "Entreprise")}
      {input("role", "Poste")}
      {input("phone", "Téléphone", "tel")}
      {input("email", "Email", "email")}
      {input("linkedin", "LinkedIn", "text", "https://www.linkedin.com/in/…")}
      <label className="flex flex-col gap-1">
        <span className={fieldLabel}>Prochaine prise de nouvelles</span>
        <input name="nextContactAt" type="date" defaultValue={relation?.nextContactAt ? format(relation.nextContactAt, "yyyy-MM-dd") : ""} className={field} />
      </label>
      <label className="flex flex-col gap-1 sm:col-span-2">
        <span className={fieldLabel}>Notes</span>
        <textarea name="notes" rows={3} defaultValue={relation?.notes ?? ""} placeholder="Comment on se connaît, ce qui compte pour elle ou lui, ce qu'elle ou il peut apporter…" className={textarea} />
      </label>
    </div>
  );
}
