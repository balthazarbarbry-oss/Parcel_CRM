import { isMobileNumber, type PlanContact } from "@/lib/contactPlan";
import { MAIL_PERSONAL, mailRank } from "@/lib/mailKind";
import type { Channel } from "@/lib/outcomes";

/**
 * Canal à privilégier pour un contact, d'après ce qu'on sait de lui (canaux arrêtés exclus) :
 * adresse mail personnelle, puis mobile, puis profil LinkedIn, puis un autre numéro, puis une adresse générique.
 */
export function preferredChannel(
  c: Pick<PlanContact, "name" | "email" | "email2" | "phone" | "phone2" | "linkedin" | "stoppedChannels">,
  companyName?: string | null
): { channel: Channel; why: string } | null {
  const open = (ch: Channel) => !c.stoppedChannels.includes(ch);
  const mail = c.email ?? c.email2;
  const phones = [c.phone, c.phone2].filter((p): p is string => !!p?.trim());
  if (open("EMAIL") && mail && mailRank(mail, { contactName: c.name, companyName }) >= MAIL_PERSONAL) return { channel: "EMAIL", why: "adresse mail personnelle" };
  if (open("CALL") && phones.some((p) => isMobileNumber(p))) return { channel: "CALL", why: "numéro mobile" };
  if (open("LINKEDIN") && c.linkedin) return { channel: "LINKEDIN", why: "profil LinkedIn" };
  if (open("CALL") && phones.length) return { channel: "CALL", why: "numéro de téléphone" };
  if (open("EMAIL") && mail) return { channel: "EMAIL", why: "seule adresse mail connue" };
  return null;
}
