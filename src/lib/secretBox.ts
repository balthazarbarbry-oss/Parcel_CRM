import assert from "node:assert";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

/**
 * Chiffrement des jetons Google en base (AES-256-GCM). La clé est dérivée de SESSION_SECRET : changer ce secret oblige
 * chacun à reconnecter Gmail et Google Agenda. Un ancien jeton enregistré en clair est encore lu, puis rechiffré au passage.
 */
const PREFIX = "enc:v1:";
const key = () => {
  const secret = process.env.SESSION_SECRET;
  if (!secret) throw new Error("SESSION_SECRET manquant : impossible de chiffrer les jetons Google");
  return createHash("sha256").update(`google-tokens:${secret}`).digest();
};

export const isSealed = (value: string) => value.startsWith(PREFIX);

export function seal(plain: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return PREFIX + Buffer.concat([iv, cipher.getAuthTag(), data]).toString("base64");
}

export function unseal(value: string) {
  if (!isSealed(value)) return value;
  const buf = Buffer.from(value.slice(PREFIX.length), "base64");
  const decipher = createDecipheriv("aes-256-gcm", key(), buf.subarray(0, 12));
  decipher.setAuthTag(buf.subarray(12, 28));
  return Buffer.concat([decipher.update(buf.subarray(28)), decipher.final()]).toString("utf8");
}

if (process.argv[1]?.endsWith("secretBox.ts")) {
  process.env.SESSION_SECRET ??= "test";
  const sealed = seal("ya29.token");
  assert(isSealed(sealed) && sealed !== seal("ya29.token") && unseal(sealed) === "ya29.token", "aller-retour");
  assert(unseal("plain-legacy") === "plain-legacy", "ancien jeton en clair");
  console.log("secretBox OK");
}
