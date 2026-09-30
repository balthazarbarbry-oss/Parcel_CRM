/** Ne garde que les tâches liées à une entreprise (celles de prospection : appels, mails, LinkedIn, démos). */
export function withCompany<T extends { company: unknown; companyId: string | null }>(list: T[]) {
  return list.filter((e): e is T & { company: NonNullable<T["company"]>; companyId: string } => e.company !== null && e.companyId !== null);
}
