// Vérifie le rapprochement objet du modèle ↔ mail noté dans l'historique.  node scripts/subject-test-check.mjs
import assert from "node:assert/strict";
import { bestIndex, subjectPattern } from "../src/lib/subjectPattern.ts";

const p = subjectPattern("[Entreprise] × Parcel : une idée pour vos ventes");
assert.ok(p.test("Mail envoyé depuis le CRM à Léa (lea@acme.fr) — « Acme Shop × Parcel : une idée pour vos ventes »"));
assert.ok(p.test("Mail envoyé — Envoyé depuis le CRM : « acme × parcel : UNE IDÉE pour vos ventes »"));
assert.ok(!p.test("Mail envoyé — « Acme × Parcel : autre chose »"));
assert.ok(!subjectPattern("Question rapide (prix ?)").test("« Question rapide prix »"), "les caractères spéciaux restent littéraux");
assert.ok(subjectPattern("Question rapide (prix ?)").test("« Question rapide (prix ?) »"));

const stat = (sent, replies) => ({ subject: "", sent, replies, rate: sent ? replies / sent : 0 });
assert.equal(bestIndex([stat(10, 1), stat(10, 3), stat(10, 2)]), 1);
assert.equal(bestIndex([stat(5, 1), stat(10, 2)]), 1, "à taux égal, le plus d'envois l'emporte");
console.log("subject-test-check : OK");
