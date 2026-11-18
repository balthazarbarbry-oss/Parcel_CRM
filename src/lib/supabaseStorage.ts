import { createClient } from "@supabase/supabase-js";
import { randomBytes } from "node:crypto";

const BUCKET = "product-tasks";

export function isStorageConfigured() {
  return Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
}

export function storageClient() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Stockage non configuré : SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY manquants");
  return createClient(url, key, { auth: { persistSession: false } });
}

export async function uploadProductTaskFile(taskId: string, file: File) {
  const client = storageClient();
  const ext = file.name.includes(".") ? file.name.slice(file.name.lastIndexOf(".")) : "";
  const path = `${taskId}/${Date.now()}-${randomBytes(4).toString("hex")}${ext}`;
  // Espace public (liens des pièces jointes), créé au premier envoi dans un nouveau projet (déjà existant ensuite : l'erreur est ignorée).
  await client.storage.createBucket(BUCKET, { public: true });

  const { error } = await client.storage.from(BUCKET).upload(path, file, {
    contentType: file.type || undefined,
    upsert: false,
  });
  if (error) throw new Error(`Échec de l'upload : ${error.message}`);

  const { data } = client.storage.from(BUCKET).getPublicUrl(path);
  return { url: data.publicUrl, path };
}

export async function deleteProductTaskFile(path: string) {
  const client = storageClient();
  await client.storage.from(BUCKET).remove([path]);
}
