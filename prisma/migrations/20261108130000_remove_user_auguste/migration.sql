-- Départ d'Auguste : ses fiches, ses tâches prévues et ses relations passent à Balthazar, puis son compte est supprimé.
-- Restent : ses échanges dans l'historique des fiches (son nom y est écrit), ses tâches faites et changements de statut (sans auteur).
-- Partent avec lui : sa connexion Google, ses congés, ses tâches de Management.
-- Sans danger à rejouer : une fois le compte supprimé, plus rien ne correspond.

UPDATE "Company" c SET "assignedToId" = b."id"
FROM "User" a, "User" b
WHERE (a."name" = 'auguste' OR lower(a."displayName") = 'auguste') AND b."name" = 'balthazar' AND c."assignedToId" = a."id";

UPDATE "CalendarEntry" e SET "ownerId" = b."id"
FROM "User" a, "User" b
WHERE (a."name" = 'auguste' OR lower(a."displayName") = 'auguste') AND b."name" = 'balthazar'
  AND e."ownerId" = a."id" AND e."status" = 'PLANNED' AND e."assignedTaskId" IS NULL;

UPDATE "Relation" r SET "ownerId" = b."id"
FROM "User" a, "User" b
WHERE (a."name" = 'auguste' OR lower(a."displayName") = 'auguste') AND b."name" = 'balthazar' AND r."ownerId" = a."id";

-- Seulement si Balthazar existe (sinon rien n'a été transféré).
DELETE FROM "User" a
WHERE (a."name" = 'auguste' OR lower(a."displayName") = 'auguste')
  AND EXISTS (SELECT 1 FROM "User" b WHERE b."name" = 'balthazar');
