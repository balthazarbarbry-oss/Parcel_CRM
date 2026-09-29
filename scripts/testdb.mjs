// Base Postgres locale pour tester le CRM sans jamais toucher la base Supabase de production.
// Usage :
//   node scripts/testdb.mjs          démarre la base (et la crée + migre au premier lancement), reste active
//   node scripts/testdb.mjs --reset  recrée la base de zéro, applique les migrations et le jeu de données de test
import EmbeddedPostgres from "embedded-postgres";
import { execSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";

export const TEST_PORT = 54329;
export const TEST_DB = "crm_test";
export const TEST_URL = `postgresql://postgres:postgres@localhost:${TEST_PORT}/${TEST_DB}`;

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const dataDir = path.join(root, ".testdb", "data");
const reset = process.argv.includes("--reset");
const once = process.argv.includes("--once");

const pg = new EmbeddedPostgres({
  databaseDir: dataDir,
  user: "postgres",
  password: "postgres",
  port: TEST_PORT,
  persistent: true,
  onLog: () => {},
});

// Si une base de test tourne déjà (autre terminal), on la réutilise au lieu d'en lancer une seconde.
let client = pg.getPgClient();
let startedHere = false;
try {
  await client.connect();
} catch {
  if (!existsSync(path.join(dataDir, "PG_VERSION"))) await pg.initialise();
  await pg.start();
  startedHere = true;
  client = pg.getPgClient();
  await client.connect();
}
const exists = (await client.query("SELECT 1 FROM pg_database WHERE datname = $1", [TEST_DB])).rowCount > 0;
if (reset && exists) await client.query(`DROP DATABASE ${TEST_DB} WITH (FORCE)`);
if (reset || !exists) await client.query(`CREATE DATABASE ${TEST_DB}`);
await client.end();

const env = { ...process.env, DATABASE_URL: TEST_URL, DIRECT_URL: TEST_URL };
if (reset || !exists) {
  execSync("npx prisma migrate deploy", { cwd: root, env, stdio: "inherit" });
  execSync("node scripts/seed-test.mjs", { cwd: root, env, stdio: "inherit" });
}

console.log(`Base de test prête : ${TEST_URL}`);

if (once || !startedHere) {
  if (startedHere) await pg.stop();
} else {
  const stop = async () => {
    await pg.stop();
    process.exit(0);
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  setInterval(() => {}, 1 << 30);
}
