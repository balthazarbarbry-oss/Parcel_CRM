-- Commissaires aux comptes ajoutés comme contacts par l'enrichissement (l'annuaire et Pappers les listent parmi les dirigeants) : retirés.
-- Reconnus à leur poste (« Commissaire aux comptes titulaire / suppléant »). Leurs échanges restent dans l'historique de la fiche.
-- Sans danger à rejouer : une fois retirés, plus rien ne correspond.

-- 1. Une fiche dont le contact principal était un commissaire aux comptes en reprend un : son plus ancien autre contact.
UPDATE "Contact" SET "isPrimary" = true
WHERE "id" IN (
  SELECT DISTINCT ON ("companyId") "id" FROM "Contact"
  WHERE COALESCE("role", '') !~* 'commissaires?\s+aux?\s+comptes?'
    AND "companyId" IN (SELECT "companyId" FROM "Contact" WHERE "isPrimary" AND "role" ~* 'commissaires?\s+aux?\s+comptes?')
  ORDER BY "companyId", "createdAt"
);

-- 2. Les tâches prévues pour un commissaire aux comptes passent au contact principal de la fiche (sinon elles restent sans contact).
UPDATE "CalendarEntry" e SET "contactId" = p."id"
FROM "Contact" a, "Contact" p
WHERE e."contactId" = a."id"
  AND e."status" = 'PLANNED'
  AND a."role" ~* 'commissaires?\s+aux?\s+comptes?'
  AND p."companyId" = a."companyId"
  AND p."isPrimary"
  AND COALESCE(p."role", '') !~* 'commissaires?\s+aux?\s+comptes?';

-- 3. Suppression (échanges et tâches gardés, sans contact).
DELETE FROM "Contact" WHERE "role" ~* 'commissaires?\s+aux?\s+comptes?';
