-- Mail 1 qui montre la démo de Parcel sur le catalogue du prospect : proposé d'office (avant les autres) dès que la fiche a un « Lien démo ».
-- Idempotent : ajouté seulement si aucun modèle du même nom n'existe (un modèle supprimé ne revient pas).
INSERT INTO "EmailTemplate" ("id", "name", "channel", "volet", "subject", "body", "roles", "cms", "createdAt")
SELECT $t$seed-playbook-demo$t$, $t$Mail 1 · Premier contact · Démo sur votre catalogue$t$, 'EMAIL'::"TemplateChannel", 'SALES'::"Volet",
$t$[Entreprise] : votre catalogue, conseillé par un vendeur IA$t$,
$t$Bonjour [Prénom],

J'ai fait le test sur [Entreprise] : voici ce que Parcel, notre vendeur IA, répond à un client qui demande « [Question client] » : [Lien démo]

L'IA pose les bonnes questions, compare vos produits et recommande les bons compléments, à partir de votre catalogue et sans toucher à votre site.

Si vous voulez voir le reste en 15 minutes : [Lien Calendly]

Bonne journée,
[Signature]$t$,
ARRAY[]::TEXT[], ARRAY[]::"CompanyCms"[], TIMESTAMP '2026-10-17 12:00:00'
WHERE NOT EXISTS (SELECT 1 FROM "EmailTemplate" WHERE "id" = $t$seed-playbook-demo$t$ OR ("name" = $t$Mail 1 · Premier contact · Démo sur votre catalogue$t$ AND "channel" = 'EMAIL' AND "volet" = 'SALES'));
