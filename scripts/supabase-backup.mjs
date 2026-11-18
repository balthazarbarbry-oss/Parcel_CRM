// Sauvegarde téléchargée depuis le tableau de bord Supabase (projet en pause ou bridé : « Download backups » › base de données, fichier
// db_cluster-….backup ou .backup.gz, export SQL en texte) → sauvegarde au format du CRM (db-backup.mjs), à recopier ensuite avec
// sh scripts/move-db.sh --depuis <sortie>. Seules les tables du CRM (schéma public) sont reprises ; les schémas de Supabase (auth,
// storage…) et l'historique des migrations sont ignorés. Rien n'est lu ni écrit en base.
// Usage : node scripts/supabase-backup.mjs db_cluster-….backup.gz demenagement-supabase.json.gz
import { readFileSync, writeFileSync } from "node:fs";
import { gunzipSync, gzipSync } from "node:zlib";

const [src, out] = process.argv.slice(2);
if (!src || !out) {
  console.log("Usage : node scripts/supabase-backup.mjs db_cluster-….backup.gz demenagement-supabase.json.gz");
  process.exit(1);
}
let buf = readFileSync(src);
if (buf[0] === 0x1f && buf[1] === 0x8b) buf = gunzipSync(buf);
if (buf.subarray(0, 5).toString() === "PGDMP") throw new Error("Sauvegarde au format binaire de pg_dump : non prise en charge (il faut l'export SQL en texte de Supabase).");
const text = buf.toString("utf8");

// Colonnes JSON de chaque table (lues dans les CREATE TABLE) : leur texte redevient un objet.
const jsonCols = {};
for (const m of text.matchAll(/^CREATE TABLE public\.("?)([^"\s(]+)\1 \(\n([\s\S]*?)\n\);/gm)) {
  jsonCols[m[2]] = new Set([...m[3].matchAll(/^\s+("?)([^"\s]+)\1 jsonb?\b/gm)].map((c) => c[2]));
}

// Format texte de COPY : \N = vide, échappements à la barre oblique inverse.
const ESC = { b: "\b", f: "\f", n: "\n", r: "\r", t: "\t", v: "\v" };
const field = (s) =>
  s === "\\N"
    ? null
    : s.replace(/\\(?:([0-7]{1,3})|x([0-9a-fA-F]{1,2})|(.))/g, (_, oct, hex, ch) =>
        oct ? String.fromCharCode(parseInt(oct, 8)) : hex ? String.fromCharCode(parseInt(hex, 16)) : (ESC[ch] ?? ch)
      );

const tables = {};
const copy = /^COPY public\.("?)([^"\s(]+)\1 \(([^)]*)\) FROM stdin;\n/gm;
for (let m; (m = copy.exec(text)); ) {
  const name = m[2];
  const start = m.index + m[0].length;
  const stop = text.startsWith("\\.\n", start) ? start : text.indexOf("\n\\.\n", start) + 1;
  if (stop <= 0) throw new Error(`Fin des données de ${name} introuvable : sauvegarde tronquée ?`);
  copy.lastIndex = stop;
  if (name === "_prisma_migrations") continue;
  const cols = m[3].split(", ").map((c) => c.replace(/^"|"$/g, ""));
  const json = jsonCols[name] ?? new Set();
  const lines = stop > start ? text.slice(start, stop - 1).split("\n") : [];
  tables[name] = lines.map((line) => {
    const values = line.split("\t");
    if (values.length !== cols.length) throw new Error(`${name} : ligne illisible (${values.length} valeurs pour ${cols.length} colonnes)`);
    return Object.fromEntries(cols.map((c, i) => {
      const v = field(values[i]);
      return [c, v !== null && json.has(c) ? JSON.parse(v) : v];
    }));
  });
}
if (!tables.User?.length) throw new Error("Aucun compte trouvé dans le schéma public : ce n'est pas la sauvegarde de la base du CRM ?");
// Date de la sauvegarde d'après le nom du fichier de Supabase (db_cluster-JJ-MM-AAAA@HH-MM-SS), sinon maintenant.
const d = src.match(/(\d{2})-(\d{2})-(\d{4})@(\d{2})-(\d{2})-(\d{2})/);
const at = d ? new Date(Date.UTC(+d[3], +d[2] - 1, +d[1], +d[4], +d[5], +d[6])).toISOString() : new Date().toISOString();
writeFileSync(out, gzipSync(Buffer.from(JSON.stringify({ version: 1, at, source: src, tables }))));
const n = (t) => tables[t]?.length ?? 0;
console.log(`${out} : ${Object.keys(tables).length} tables, ${n("User")} comptes, ${n("Company")} entreprises, ${n("Contact")} contacts, ${n("CalendarEntry")} tâches, ${n("Interaction")} échanges`);
