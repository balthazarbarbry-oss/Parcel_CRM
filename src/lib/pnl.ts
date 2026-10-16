/** P&L simulé : premier mois (octobre 2026) et mois suivants, au format « 2026-10 ». */
export const PNL_START = "2026-10";

/** Mois « yyyy-MM » décalé de `n` mois. */
export function addMonth(key: string, n: number): string {
  const [y, m] = key.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

/** Les `count` mois du P&L à partir de son premier mois. */
export const pnlMonths = (count: number, start = PNL_START) => Array.from({ length: count }, (_, i) => addMonth(start, i));

export const isMonthKey = (v: unknown): v is string => typeof v === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(v);

/** Ce que rapporte un client un mois donné : son tarif à partir de son premier mois payé (dès le début du P&L s'il n'est pas fixé). */
export const revenueOf = (c: { monthlyPrice: number | null; billingStart: string | null }, month: string) =>
  c.monthlyPrice && c.monthlyPrice > 0 && month >= (c.billingStart ?? PNL_START) ? c.monthlyPrice : 0;
