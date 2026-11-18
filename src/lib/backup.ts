import { prisma } from "@/lib/prisma";
import { isStorageConfigured, storageClient } from "@/lib/supabaseStorage";
import { dumpDatabase } from "../../scripts/db-backup.mjs";

const BUCKET = "backups";
const KEEP = 30;

/**
 * Sauvegarde quotidienne de la base dans un espace de stockage Supabase privé (30 derniers jours). Complète le dimanche ; les autres
 * nuits, sans le journal d'activité ni la corbeille, les deux plus grosses tables (lire toute la base chaque nuit coûtait plus de 2 Go
 * de transfert par mois, près de la moitié du quota gratuit de Supabase).
 * Restauration : node scripts/db-backup.mjs restore fichier.json.gz (dans une base vide créée par les migrations).
 */
const HEAVY = ["Activity", "DeletedCompany"];
export async function backupDatabase() {
  if (!isStorageConfigured()) throw new Error("Stockage Supabase non configuré : sauvegarde impossible");
  const client = storageClient();
  // Espace privé, créé au premier passage (déjà existant ensuite : l'erreur est ignorée).
  await client.storage.createBucket(BUCKET, { public: false });
  const file = `crm-${new Date().toISOString().slice(0, 10)}.json.gz`;
  const full = new Date().getUTCDay() === 0;
  const { error } = await client.storage.from(BUCKET).upload(file, await dumpDatabase(prisma, full ? [] : HEAVY), { contentType: "application/gzip", upsert: true });
  if (error) throw new Error(`Sauvegarde non envoyée : ${error.message}`);
  const { data: files } = await client.storage.from(BUCKET).list("", { sortBy: { column: "name", order: "desc" }, limit: 1000 });
  const old = (files ?? []).map((f) => f.name).filter((n) => n.startsWith("crm-")).slice(KEEP);
  if (old.length) await client.storage.from(BUCKET).remove(old);
  return { file, full, removed: old.length };
}
