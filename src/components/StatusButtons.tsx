const base = "h-7 w-7 rounded flex items-center justify-center text-sm font-bold text-white transition-colors shrink-0";

export function DoneButton({
  action,
  label = "Fait",
}: {
  action: (formData: FormData) => void | Promise<void>;
  label?: string;
}) {
  return (
    <form action={action}>
      <button type="submit" title={label} aria-label={label} className={`${base} bg-emerald-500 hover:bg-emerald-600`}>
        ✓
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
      <button type="submit" title={label} aria-label={label} className={`${base} bg-red-500 hover:bg-red-600`}>
        ✕
      </button>
    </form>
  );
}
