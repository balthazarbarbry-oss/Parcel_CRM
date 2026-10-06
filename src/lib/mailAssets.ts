import { prisma } from "@/lib/prisma";
import { richToHtml, linksToText } from "@/lib/mailHtml";

/**
 * Réglages de mail propres à chaque personne :
 * - signature du CRM : texte mis en forme (gras, italique, liens) + une image (logo), intégrée au mail (pièce « inline »), utilisée à la
 *   place de la signature Gmail quand elle est activée ;
 * - document PDF à joindre aux mails (coché par défaut ou non dans la fenêtre d'envoi) ;
 * - modèle de mail favori, proposé par défaut pour les nouveaux mails (les relances gardent le modèle de relance).
 * Les fichiers sont dans MailAsset ; les réglages dans Setting.
 */
export const SIGNATURE_IMAGE = "SIGNATURE_IMAGE";
export const PDF = "PDF";
export const LIMITS = { [SIGNATURE_IMAGE]: 1_000_000, [PDF]: 3_000_000 } as const;
export const SIGNATURE_IMAGE_TYPES = ["image/png", "image/jpeg", "image/gif"];
/** Identifiant de l'image dans le mail (Content-ID). */
export const SIGNATURE_CID = "parcel-signature-logo";

export type SignatureSettings = { enabled: boolean; text: string; imageId: string | null; imageWidth: number };
export type AttachmentSettings = { assetId: string | null; auto: boolean };

const sigKey = (uid: string) => `mailSignature:${uid}`;
const pdfKey = (uid: string) => `mailAttachment:${uid}`;
const favKey = (uid: string) => `favoriteTemplate:${uid}:EMAIL`;

async function readJson<T>(key: string, fallback: T): Promise<T> {
  const row = await prisma.setting.findUnique({ where: { key } });
  if (!row) return fallback;
  try {
    return { ...fallback, ...(JSON.parse(row.value) as Partial<T>) };
  } catch {
    return fallback;
  }
}
const writeJson = (key: string, value: unknown) =>
  prisma.setting.upsert({ where: { key }, create: { key, value: JSON.stringify(value) }, update: { value: JSON.stringify(value) } });

export const getSignature = (uid: string) => readJson<SignatureSettings>(sigKey(uid), { enabled: false, text: "", imageId: null, imageWidth: 140 });
export const getAttachment = (uid: string) => readJson<AttachmentSettings>(pdfKey(uid), { assetId: null, auto: false });

export async function saveSignature(uid: string, s: Partial<SignatureSettings>) {
  const cur = await getSignature(uid);
  const next: SignatureSettings = {
    enabled: s.enabled ?? cur.enabled,
    text: (s.text ?? cur.text).slice(0, 4000),
    imageId: s.imageId === undefined ? cur.imageId : s.imageId,
    imageWidth: Math.max(40, Math.min(400, Math.round(Number(s.imageWidth ?? cur.imageWidth)) || 140)),
  };
  await writeJson(sigKey(uid), next);
  return next;
}

export async function saveAttachment(uid: string, a: Partial<AttachmentSettings>) {
  const cur = await getAttachment(uid);
  const next: AttachmentSettings = { assetId: a.assetId === undefined ? cur.assetId : a.assetId, auto: a.auto ?? cur.auto };
  await writeJson(pdfKey(uid), next);
  return next;
}

/** Enregistre un fichier (image de signature ou PDF) et remplace le précédent du même genre. */
export async function storeAsset(uid: string, kind: typeof SIGNATURE_IMAGE | typeof PDF, file: { name: string; type: string; bytes: Uint8Array }) {
  const asset = await prisma.mailAsset.create({
    data: { userId: uid, kind, filename: file.name.slice(0, 120) || (kind === PDF ? "document.pdf" : "signature.png"), mime: file.type, size: file.bytes.byteLength, data: Buffer.from(file.bytes) },
    select: { id: true, filename: true, size: true },
  });
  await prisma.mailAsset.deleteMany({ where: { userId: uid, kind, id: { not: asset.id } } });
  if (kind === SIGNATURE_IMAGE) await saveSignature(uid, { imageId: asset.id });
  else await saveAttachment(uid, { assetId: asset.id });
  return asset;
}

export async function removeAsset(uid: string, kind: typeof SIGNATURE_IMAGE | typeof PDF) {
  await prisma.mailAsset.deleteMany({ where: { userId: uid, kind } });
  if (kind === SIGNATURE_IMAGE) await saveSignature(uid, { imageId: null });
  else await saveAttachment(uid, { assetId: null });
}

export const assetInfo = (id: string | null) =>
  id ? prisma.mailAsset.findUnique({ where: { id }, select: { id: true, filename: true, size: true, mime: true, kind: true, userId: true } }) : null;

/**
 * Signature du CRM prête pour le mail (null si désactivée ou vide) : HTML avec l'image intégrée (cid:…), version texte, et l'image
 * à joindre « inline ». `imageSrc` : adresse de l'image pour un aperçu dans le CRM (au lieu du cid).
 */
export async function crmSignature(uid: string, opts: { imageSrc?: (id: string) => string } = {}) {
  const s = await getSignature(uid);
  if (!s.enabled) return null;
  const image = s.imageId ? await prisma.mailAsset.findUnique({ where: { id: s.imageId } }) : null;
  if (!s.text.trim() && !image) return null;
  const src = image ? (opts.imageSrc ? opts.imageSrc(image.id) : `cid:${SIGNATURE_CID}`) : null;
  const html = [
    s.text.trim() ? `<div>${richToHtml(s.text.trim())}</div>` : "",
    src ? `<div><img src="${src}" width="${s.imageWidth}" alt="" style="width:${s.imageWidth}px;max-width:100%;height:auto;border:0"></div>` : "",
  ].join("");
  return {
    html,
    text: linksToText(s.text.trim()),
    inline: image ? [{ cid: SIGNATURE_CID, filename: image.filename, mime: image.mime, data: Buffer.from(image.data) }] : [],
  };
}

/** Le PDF à joindre (fichier compris), ou null. */
export async function mailPdf(uid: string) {
  const a = await getAttachment(uid);
  if (!a.assetId) return null;
  const file = await prisma.mailAsset.findUnique({ where: { id: a.assetId } });
  return file ? { auto: a.auto, filename: file.filename, mime: file.mime, size: file.size, data: Buffer.from(file.data) } : null;
}

export async function getFavoriteTemplate(uid: string) {
  return (await prisma.setting.findUnique({ where: { key: favKey(uid) } }))?.value ?? null;
}
export async function setFavoriteTemplate(uid: string, templateId: string | null) {
  if (templateId) await prisma.setting.upsert({ where: { key: favKey(uid) }, create: { key: favKey(uid), value: templateId }, update: { value: templateId } });
  else await prisma.setting.deleteMany({ where: { key: favKey(uid) } });
}
