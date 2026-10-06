/**
 * Stockage privé des documents à joindre aux mails (Supabase Storage, compartiment « mail-files », jamais public).
 * Les fichiers lourds ne passent pas par le serveur du CRM (Vercel refuse plus de 4,5 Mo par requête) : le navigateur les dépose
 * directement grâce à une adresse d'envoi signée, valable quelques minutes ; le serveur les relit au moment d'envoyer le mail.
 * Configuration : SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY (déjà utilisés pour les fichiers Tech), ou MAIL_STORAGE_URL / MAIL_STORAGE_KEY.
 */
const BUCKET = "mail-files";
const base = () => (process.env.MAIL_STORAGE_URL || process.env.SUPABASE_URL || "").replace(/\/$/, "");
const key = () => process.env.MAIL_STORAGE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || "";
export const mailStorageReady = () => Boolean(base() && key());

const auth = () => ({ authorization: `Bearer ${key()}`, apikey: key() });
const objectUrl = (path: string) => `${base()}/storage/v1/object/${BUCKET}/${path.split("/").map(encodeURIComponent).join("/")}`;

let bucketReady: Promise<void> | null = null;
/** Crée le compartiment privé au premier usage (sans effet s'il existe déjà). */
function ensureBucket() {
  bucketReady ??= fetch(`${base()}/storage/v1/bucket`, {
    method: "POST",
    headers: { ...auth(), "content-type": "application/json" },
    body: JSON.stringify({ id: BUCKET, name: BUCKET, public: false }),
  })
    .then(async (r) => {
      if (r.ok) return;
      const text = await r.text();
      if (!/already exists|Duplicate|409/i.test(text) && r.status !== 409) throw new Error(`Stockage : ${text.slice(0, 200)}`);
    })
    .catch((e) => {
      bucketReady = null;
      throw e;
    });
  return bucketReady;
}

/** Adresse d'envoi signée pour que le navigateur dépose le fichier lui-même (PUT). */
export async function signedUploadUrl(path: string) {
  await ensureBucket();
  const r = await fetch(`${base()}/storage/v1/object/upload/sign/${BUCKET}/${path.split("/").map(encodeURIComponent).join("/")}`, {
    method: "POST",
    headers: { ...auth(), "content-type": "application/json" },
    body: "{}",
  });
  if (!r.ok) throw new Error(`Stockage : adresse d'envoi refusée (${r.status})`);
  const { url } = (await r.json()) as { url: string };
  return `${base()}/storage/v1${url}`;
}

/** Début du fichier (pour vérifier son format) et sa taille réelle. */
export async function headOf(path: string): Promise<{ head: Buffer; size: number } | null> {
  const r = await fetch(objectUrl(path), { headers: { ...auth(), range: "bytes=0-15" } });
  if (!r.ok) return null;
  const head = Buffer.from(await r.arrayBuffer()).subarray(0, 16);
  const total = Number(r.headers.get("content-range")?.split("/")[1] ?? r.headers.get("content-length") ?? 0);
  return { head, size: total };
}

/** Adresse de lecture signée (5 minutes) : un document lourd s'ouvre directement depuis le stockage, sans passer par le serveur. */
export async function signedDownloadUrl(path: string) {
  const r = await fetch(`${base()}/storage/v1/object/sign/${BUCKET}/${path.split("/").map(encodeURIComponent).join("/")}`, {
    method: "POST",
    headers: { ...auth(), "content-type": "application/json" },
    body: JSON.stringify({ expiresIn: 300 }),
  });
  if (!r.ok) throw new Error(`Stockage : lien refusé (${r.status})`);
  const { signedURL } = (await r.json()) as { signedURL: string };
  return `${base()}/storage/v1${signedURL}`;
}

export async function download(path: string): Promise<Buffer> {
  const r = await fetch(objectUrl(path), { headers: auth(), signal: AbortSignal.timeout(45_000) });
  if (!r.ok) throw new Error(`Document introuvable dans le stockage (${r.status})`);
  return Buffer.from(await r.arrayBuffer());
}

export async function removeFiles(paths: string[]) {
  if (!paths.length || !mailStorageReady()) return;
  await fetch(`${base()}/storage/v1/object/${BUCKET}`, {
    method: "DELETE",
    headers: { ...auth(), "content-type": "application/json" },
    body: JSON.stringify({ prefixes: paths }),
  }).catch(() => {});
}
