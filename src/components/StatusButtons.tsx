import { Check, X } from "lucide-react";
import { iconBtn } from "@/lib/ui";

export function DoneButton({
  action,
  label = "Fait",
}: {
  action: (formData: FormData) => void | Promise<void>;
  label?: string;
}) {
  return (
    <form action={action}>
      <button type="submit" title={label} aria-label={label} className={iconBtn("success")}>
        <Check aria-hidden className="h-4 w-4" strokeWidth={2.5} />
      </button>
    </form>
  );
}

export function NoResponseButton({
  action,
  label = "Sans réponse",
}: {
  action: (formData: FormData) => void | Promise<void>;
  label?: string;
}) {
  return (
    <form action={action}>
      <button type="submit" title={label} aria-label={label} className={iconBtn("danger")}>
        <X aria-hidden className="h-4 w-4" strokeWidth={2.5} />
      </button>
    </form>
  );
}
