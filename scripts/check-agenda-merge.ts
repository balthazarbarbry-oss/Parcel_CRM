// Vérification rapide de la fusion des doublons de l'agenda : npx tsx scripts/check-agenda-merge.ts
import assert from "node:assert/strict";
import { mergeDuplicates, type AgendaEvent } from "../src/lib/agendaData";

const ev = (o: Partial<AgendaEvent>): AgendaEvent =>
  ({ id: "x", source: "google", kind: "external", dayKey: "2026-12-02", startMin: 600, endMin: 630, time: "10:00", endTime: "10:30", title: "Point", ownerId: null, ownerName: null, participantIds: [], participantNames: [], meetUrl: null, session: null, ...o }) as AgendaEvent;

// Démo du CRM + invitation Google chez l'associé : un seul bloc, celui du CRM, avec l'associé en participant.
const crm = ev({ id: "c1", source: "crm", kind: "meeting", title: "Decathlon", ownerId: "u1", ownerName: "Balthazar" });
const inv = ev({ id: "g:abc", title: "Démo Parcel × Decathlon", ownerId: "u2", ownerName: "Alexis", endMin: 660 });
const one = mergeDuplicates([inv, crm]);
assert.equal(one.length, 1);
assert.equal(one[0].id, "c1");
assert.deepEqual(one[0].participantNames, ["Alexis"]);
assert.equal(one[0].endMin, 660);

// Même événement Google dans deux agendas de l'équipe : fusionné.
assert.equal(mergeDuplicates([ev({ id: "g:z", ownerId: "u1" }), ev({ id: "g:z", ownerId: "u2" })]).length, 1);
// Même visio : fusionné.
assert.equal(mergeDuplicates([ev({ id: "g:1", title: "A", meetUrl: "https://meet.google.com/aaa" }), ev({ id: "g:2", title: "B", meetUrl: "https://meet.google.com/aaa" })]).length, 1);
// Deux rendez-vous différents à la même heure : gardés tous les deux.
assert.equal(mergeDuplicates([ev({ id: "g:1", title: "Banque" }), ev({ id: "g:2", title: "Dentiste" })]).length, 2);
// Même titre mais pas la même heure : gardés.
assert.equal(mergeDuplicates([ev({ id: "g:1" }), ev({ id: "g:2", startMin: 660 })]).length, 2);
console.log("Fusion des doublons de l'agenda : OK");
