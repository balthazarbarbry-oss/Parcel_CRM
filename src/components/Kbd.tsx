export function Kbd({ children, dark = false }: { children: React.ReactNode; dark?: boolean }) {
  return (
    <kbd
      className={`inline-flex min-w-5 items-center justify-center rounded border px-1 py-px font-mono text-[11px] leading-none ${
        dark ? "border-white/40 text-white/90" : "border-black/20 bg-white text-slate-500"
      }`}
    >
      {children}
    </kbd>
  );
}
