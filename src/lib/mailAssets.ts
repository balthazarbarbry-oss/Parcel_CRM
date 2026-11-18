import { randomBytes } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { linksToText, signatureHtml, type SignatureLayout } from "@/lib/mailHtml";
import { download, headOf, mailStorageReady, removeFiles, signedUploadUrl } from "@/lib/mailStorage";

/**
 * Réglages de mail propres à chaque personne :
 * - signature du CRM : texte mis en forme (gras, italique, liens) + une image (logo), mise en page « logo à gauche, trait, texte à droite »
 *   ou « logo sous le texte », intégrée au mail (pièce « inline ») à la place de la signature Gmail quand elle est activée ;
 * - documents à joindre (PDF, Word, PowerPoint, Excel), cochés d'office ou non dans la fenêtre d'envoi : jusqu'à 20 Mo chacun via le stockage
 *   privé (le navigateur les y dépose directement), 3 Mo sans stockage configuré ;
 * - modèle de mail favori, proposé par défaut pour les nouveaux mails (les relances gardent le modèle de relance).
 */
export const SIGNATURE_IMAGE = "SIGNATURE_IMAGE";
export const PDF = "PDF";
export const SIGNATURE_IMAGE_LIMIT = 1_000_000;
/** Taille max d'un document : stockage privé (envoi direct depuis le navigateur) ou, sans stockage, en base via le serveur. */
export const DOC_LIMIT_STORAGE = 20_000_000;
export const DOC_LIMIT_DIRECT = 3_000_000;
/** Total des pièces jointes d'un mail (Gmail refuse au-delà de 25 Mo, encodage compris). */
export const MAIL_ATTACHMENTS_LIMIT = 20_000_000;
export const MAX_DOCS = 10;
export const SIGNATURE_IMAGE_TYPES = ["image/png", "image/jpeg", "image/gif"];
/** Identifiant de l'image dans le mail (Content-ID). */
export const SIGNATURE_CID = "parcel-signature-logo";

export type SignatureSettings = { enabled: boolean; text: string; imageId: string | null; imageWidth: number; layout: SignatureLayout; bigName: boolean };

const sigKey = (uid: string) => `mailSignature:${uid}`;
const favKey = (uid: string) => `favoriteTemplate:${uid}:EMAIL`;

export async function getSignature(uid: string): Promise<SignatureSettings> {
  const fallback: SignatureSettings = { enabled: false, text: "", imageId: null, imageWidth: 110, layout: "side", bigName: true };
  const row = await prisma.setting.findUnique({ where: { key: sigKey(uid) } });
  if (!row) return fallback;
  try {
    return { ...fallback, ...(JSON.parse(row.value) as Partial<SignatureSettings>) };
  } catch {
    return fallback;
  }
}

export async function saveSignature(uid: string, s: Partial<SignatureSettings>) {
  const cur = await getSignature(uid);
  const next: SignatureSettings = {
    enabled: s.enabled ?? cur.enabled,
    text: (s.text ?? cur.text).slice(0, 4000),
    imageId: s.imageId === undefined ? cur.imageId : s.imageId,
    imageWidth: Math.max(40, Math.min(400, Math.round(Number(s.imageWidth ?? cur.imageWidth)) || 110)),
    layout: s.layout === "below" || s.layout === "side" ? s.layout : cur.layout,
    bigName: s.bigName ?? cur.bigName,
  };
  const value = JSON.stringify(next);
  await prisma.setting.upsert({ where: { key: sigKey(uid) }, create: { key: sigKey(uid), value }, update: { value } });
  return next;
}

// ---------- Fichiers ----------

/** Formats de documents acceptés : vérifiés sur le contenu du fichier, pas seulement sur son nom. */
const DOC_TYPES: { ext: RegExp; mime: string; magic: (h: Buffer) => boolean }[] = [
  { ext: /\.pdf$/i, mime: "application/pdf", magic: (h) => h.subarray(0, 5).toString("latin1") === "%PDF-" },
  { ext: /\.docx$/i, mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", magic: (h) => h.subarray(0, 4).toString("latin1") === "PK\x03\x04" },
  { ext: /\.pptx$/i, mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation", magic: (h) => h.subarray(0, 4).toString("latin1") === "PK\x03\x04" },
  { ext: /\.xlsx$/i, mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", magic: (h) => h.subarray(0, 4).toString("latin1") === "PK\x03\x04" },
];
export const DOC_ACCEPT = ".pdf,.docx,.pptx,.xlsx";
export const docType = (filename: string) => DOC_TYPES.find((t) => t.ext.test(filename)) ?? null;

export function imageType(head: Buffer) {
  if (head[0] === 0x89 && head.subarray(1, 4).toString("latin1") === "PNG") return "image/png";
  if (head[0] === 0xff && head[1] === 0xd8) return "image/jpeg";
  if (head.subarray(0, 3).toString("latin1") === "GIF") return "image/gif";
  return null;
}

const cleanName = (name: string, fallback: string) => name.replace(/[\r\n"\\/]+/g, " ").trim().slice(0, 120) || fallback;

/** Image de signature (remplace la précédente), gardée en base. */
export async function storeSignatureImage(uid: string, file: { name: string; type: string; bytes: Uint8Array }) {
  const asset = await prisma.mailAsset.create({
    data: { userId: uid, kind: SIGNATURE_IMAGE, filename: cleanName(file.name, "signature.png"), mime: file.type, size: file.bytes.byteLength, data: Buffer.from(file.bytes) },
    select: { id: true, filename: true, size: true },
  });
  await prisma.mailAsset.deleteMany({ where: { userId: uid, kind: SIGNATURE_IMAGE, id: { not: asset.id } } });
  await saveSignature(uid, { imageId: asset.id });
  return asset;
}

/** Petit document gardé en base (sans stockage configuré). */
export async function storeSmallDocument(uid: string, file: { name: string; bytes: Uint8Array }) {
  const t = docType(file.name);
  if (!t || !t.magic(Buffer.from(file.bytes.slice(0, 16)))) throw new Error("Format accepté : PDF, Word (.docx), PowerPoint (.pptx) ou Excel (.xlsx)");
  if ((await prisma.mailAsset.count({ where: { userId: uid, kind: PDF } })) >= MAX_DOCS) throw new Error(`${MAX_DOCS} documents au plus : retires-en un d'abord`);
  return prisma.mailAsset.create({
    data: { userId: uid, kind: PDF, filename: cleanName(file.name, "document.pdf"), mime: t.mime, size: file.bytes.byteLength, data: Buffer.from(file.bytes), autoAttach: true },
    select: { id: true, filename: true, size: true },
  });
}

/** Étape 1 d'un document lourd : adresse signée où le navigateur dépose le fichier, directement dans le stockage privé. */
export async function prepareDocumentUpload(uid: string, filename: string, size: number) {
  if (!mailStorageReady()) return { mode: "direct" as const, limit: DOC_LIMIT_DIRECT };
  const t = docType(filename);
  if (!t) throw new Error("Format accepté : PDF, Word (.docx), PowerPoint (.pptx) ou Excel (.xlsx)");
  if (!(size > 0) || size > DOC_LIMIT_STORAGE) throw new Error(`Document trop lourd : ${DOC_LIMIT_STORAGE / 1_000_000} Mo au plus (limite des pièces jointes de Gmail)`);
  if ((await prisma.mailAsset.count({ where: { userId: uid, kind: PDF } })) >= MAX_DOCS) throw new Error(`${MAX_DOCS} documents au plus : retires-en un d'abord`);
  const path = `${uid}/${Date.now()}-${randomBytes(6).toString("hex")}${filename.match(/\.[a-z0-9]+$/i)?.[0]?.toLowerCase() ?? ""}`;
  return { mode: "storage" as const, path, uploadUrl: await signedUploadUrl(path), contentType: t.mime };
}

/** Étape 2 : le fichier est déposé ; on vérifie son format et sa taille réels, puis on l'ajoute aux documents. */
export async function completeDocumentUpload(uid: string, path: string, filename: string) {
  if (!path.startsWith(`${uid}/`) || path.includes("..")) throw new Error("Document invalide");
  const t = docType(filename);
  const head = await headOf(path);
  if (!t || !head || !t.magic(head.head)) {
    await removeFiles([path]);
    throw new Error("Ce fichier n'est pas un PDF, Word, PowerPoint ou Excel valide");
  }
  if (head.size > DOC_LIMIT_STORAGE) {
    await removeFiles([path]);
    throw new Error(`Document trop lourd : ${DOC_LIMIT_STORAGE / 1_000_000} Mo au plus`);
  }
  return prisma.mailAsset.create({
    data: { userId: uid, kind: PDF, filename: cleanName(filename, "document.pdf"), mime: t.mime, size: head.size, storagePath: path, autoAttach: true },
    select: { id: true, filename: true, size: true },
  });
}

export async function removeAsset(uid: string, id: string) {
  const asset = await prisma.mailAsset.findFirst({ where: { id, userId: uid } });
  if (!asset) return;
  await prisma.mailAsset.delete({ where: { id: asset.id } });
  if (asset.storagePath) await removeFiles([asset.storagePath]);
  if (asset.kind === SIGNATURE_IMAGE) await saveSignature(uid, { imageId: null });
}

export const setAutoAttach = (uid: string, id: string, auto: boolean) => prisma.mailAsset.updateMany({ where: { id, userId: uid, kind: PDF }, data: { autoAttach: auto } });

export const assetInfo = (id: string | null) =>
  id ? prisma.mailAsset.findUnique({ where: { id }, select: { id: true, filename: true, size: true, mime: true, kind: true, userId: true } }) : null;

export const listDocuments = (uid: string) =>
  prisma.mailAsset.findMany({ where: { userId: uid, kind: PDF }, orderBy: { createdAt: "asc" }, select: { id: true, filename: true, size: true, mime: true, autoAttach: true } });

/**
 * Contenu d'un fichier joint (signature, document), lu une fois par serveur puis gardé en mémoire : un fichier n'est jamais modifié
 * (on en ajoute un autre), et le relire en base à chaque mail envoyé coûtait près d'un mégaoctet de transfert à chaque fois.
 */
const bytesCache = new Map<string, Buffer>();
export async function assetBytesById(id: string): Promise<Buffer | null> {
  const hit = bytesCache.get(id);
  if (hit) return hit;
  const asset = await prisma.mailAsset.findUnique({ where: { id }, select: { data: true, storagePath: true } });
  if (!asset) return null;
  const bytes = await assetBytes(asset);
  if (bytesCache.size >= 20) bytesCache.clear();
  bytesCache.set(id, bytes);
  return bytes;
}

/** Contenu d'un fichier, en base ou dans le stockage. */
export async function assetBytes(asset: { data: Uint8Array | null; storagePath: string | null }): Promise<Buffer> {
  if (asset.data) return Buffer.from(asset.data);
  if (asset.storagePath) return download(asset.storagePath);
  throw new Error("Fichier vide");
}

/**
 * Signature du CRM prête pour le mail (null si désactivée ou vide) : HTML avec l'image intégrée (cid:…), version texte, et l'image
 * à joindre « inline ». `imageSrc` : adresse de l'image pour un aperçu dans le CRM (au lieu du cid).
 */
export async function crmSignature(uid: string, opts: { imageSrc?: (id: string) => string } = {}) {
  // Une signature enregistrée dans le CRM part sur tous les mails (plus de case « utiliser cette signature »).
  const s = await getSignature(uid);
  const image = s.imageId ? await prisma.mailAsset.findUnique({ where: { id: s.imageId }, select: { id: true, filename: true, mime: true } }) : null;
  // Aperçu dans le CRM : l'image vient de son adresse, son contenu n'est pas lu.
  const imageData = image && !opts.imageSrc ? await assetBytesById(image.id) : null;
  if (!s.text.trim() && !image) return null;
  const src = image ? (opts.imageSrc ? opts.imageSrc(image.id) : `cid:${SIGNATURE_CID}`) : null;
  return {
    html: signatureHtml({ text: s.text, layout: s.layout, bigName: s.bigName, imageSrc: src, imageWidth: s.imageWidth }),
    text: linksToText(s.text.trim()),
    inline: image && imageData ? [{ cid: SIGNATURE_CID, filename: image.filename, mime: image.mime, data: imageData }] : [],
  };
}

/** Pièce jointe impossible (trop lourde, introuvable) : le message est montré tel quel. */
export class AttachmentError extends Error {}

/**
 * Documents proposés dans un mail : les siens ; sans document à soi, ceux que l'équipe joint d'office (la présentation de Parcel),
 * une fois chacun (même nom de fichier chez deux personnes : le plus ancien).
 */
export async function mailDocuments(uid: string) {
  const own = await listDocuments(uid);
  if (own.length) return own;
  const team = await prisma.mailAsset.findMany({
    where: { kind: PDF, autoAttach: true },
    orderBy: { createdAt: "asc" },
    select: { id: true, filename: true, size: true, mime: true, autoAttach: true },
  });
  return team.filter((d, i) => team.findIndex((x) => x.filename === d.filename) === i);
}

/** Documents à joindre à un mail : ceux choisis (`ids`), sinon ceux cochés d'office, parmi ceux proposés. Refusé au-delà de la limite de Gmail. */
export async function attachmentsFor(uid: string, ids?: string[] | null) {
  const allowed = (await mailDocuments(uid)).filter((d) => (ids ? ids.includes(d.id) : d.autoAttach));
  const docs = await prisma.mailAsset.findMany({ where: { id: { in: allowed.map((d) => d.id) } }, orderBy: { createdAt: "asc" }, select: { id: true, filename: true, mime: true, size: true } });
  const total = docs.reduce((n, d) => n + d.size, 0);
  if (total > MAIL_ATTACHMENTS_LIMIT) throw new AttachmentError(`Pièces jointes trop lourdes pour Gmail (${Math.round(total / 1_000_000)} Mo, ${MAIL_ATTACHMENTS_LIMIT / 1_000_000} Mo au plus par mail) : décoche un document`);
  try {
    return await Promise.all(
      docs.map(async (d) => {
        const data = await assetBytesById(d.id);
        if (!data) throw new Error(`${d.filename} introuvable`);
        return { filename: d.filename, mime: d.mime, data };
      })
    );
  } catch (e) {
    throw new AttachmentError(`Pièce jointe indisponible : ${(e as Error).message}`);
  }
}

export async function getFavoriteTemplate(uid: string) {
  return (await prisma.setting.findUnique({ where: { key: favKey(uid) } }))?.value ?? null;
}
export async function setFavoriteTemplate(uid: string, templateId: string | null) {
  if (templateId) await prisma.setting.upsert({ where: { key: favKey(uid) }, create: { key: favKey(uid), value: templateId }, update: { value: templateId } });
  else await prisma.setting.deleteMany({ where: { key: favKey(uid) } });
}
