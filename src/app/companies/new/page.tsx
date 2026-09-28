import { createCompany } from "@/app/actions";
import { pipelineStatusLabels, pipelineStatusOrder } from "@/lib/labels";

export default function NewCompanyPage() {
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-semibold tracking-tight">
        Nouvelle entreprise
      </h1>
      <form action={createCompany} className="flex flex-col gap-4 bg-white border border-black/10 rounded-lg p-6">
        <Field label="Nom de l'entreprise" name="name" required />
        <Field label="Secteur" name="sector" />
        <Field label="Site web" name="website" placeholder="https://" />
        <Field label="Taille" name="size" placeholder="ex: 50-100 salariés" />

        <label className="flex flex-col gap-1 text-sm">
          <span className="font-medium text-slate-700">Statut initial</span>
          <select
            name="status"
            defaultValue="TO_CONTACT"
            className="border border-black/15 rounded-md px-3 py-2"
          >
            {pipelineStatusOrder.map((status) => (
              <option key={status} value={status}>
                {pipelineStatusLabels[status]}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1 text-sm">
          <span className="font-medium text-slate-700">Notes</span>
          <textarea
            name="notes"
            rows={3}
            className="border border-black/15 rounded-md px-3 py-2"
          />
        </label>

        <button
          type="submit"
          className="self-start rounded-md bg-blue-950 text-white text-sm px-4 py-2 hover:bg-blue-900 transition-colors"
        >
          Créer l&apos;entreprise
        </button>
      </form>
    </div>
  );
}

function Field({
  label,
  name,
  required,
  placeholder,
}: {
  label: string;
  name: string;
  required?: boolean;
  placeholder?: string;
}) {
  return (
    <label className="flex flex-col gap-1 text-sm">
      <span className="font-medium text-slate-700">{label}</span>
      <input
        name={name}
        required={required}
        placeholder={placeholder}
        className="border border-black/15 rounded-md px-3 py-2"
      />
    </label>
  );
}
