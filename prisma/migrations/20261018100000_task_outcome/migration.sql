-- Résultat et motif de refus de chaque tâche terminée (suivi hebdomadaire, taux de conversion, objections). Idempotent.
ALTER TABLE "CalendarEntry" ADD COLUMN IF NOT EXISTS "outcome" TEXT;
ALTER TABLE "CalendarEntry" ADD COLUMN IF NOT EXISTS "reason" TEXT;
CREATE INDEX IF NOT EXISTS "CalendarEntry_completedAt_outcome_idx" ON "CalendarEntry"("completedAt", "outcome");

-- Tâches déjà terminées : leur résultat se relit dans l'entrée d'historique qu'elles ont laissée (« Pas de réponse », « Mail envoyé — … »).
UPDATE "CalendarEntry" AS e
SET "outcome" = m.key
FROM "Interaction" AS i,
  (VALUES
    ('CALL', 'Intéressé', 'INTERESTED'),
    ('CALL', 'Veut un mail', 'WANTS_MAIL'),
    ('CALL', 'Rappel demandé', 'CALLBACK'),
    ('CALL', 'Pas de réponse', 'NO_ANSWER'),
    ('CALL', 'Décroché, à suivre', 'TALKED'),
    ('CALL', 'Mauvais numéro', 'WRONG_NUMBER'),
    ('CALL', 'Pas intéressé', 'NOT_INTERESTED'),
    ('CALL', 'Messagerie', 'VOICEMAIL'),
    ('CALL', 'Barrage standard', 'GATEKEEPER'),
    ('EMAIL', 'Répondu, intéressé', 'INTERESTED'),
    ('EMAIL', 'Adresse invalide', 'BOUNCED'),
    ('EMAIL', 'Mail envoyé', 'SENT'),
    ('EMAIL', 'Répondu, à suivre', 'TALKED'),
    ('EMAIL', 'Pas intéressé', 'NOT_INTERESTED'),
    ('FOLLOW_UP', 'Mail envoyé', 'SENT'),
    ('FOLLOW_UP', 'Pas intéressé', 'NOT_INTERESTED'),
    ('LINKEDIN', 'Répondu, intéressé', 'INTERESTED'),
    ('LINKEDIN', 'Profil introuvable', 'NOT_FOUND'),
    ('LINKEDIN', 'Message envoyé', 'SENT'),
    ('LINKEDIN', 'En attente d''acceptation', 'PENDING_ACCEPT'),
    ('LINKEDIN', 'Répondu, à suivre', 'TALKED'),
    ('LINKEDIN', 'Pas intéressé', 'NOT_INTERESTED')
  ) AS m(type, label, key)
WHERE i."calendarEntryId" = e."id"
  AND e."outcome" IS NULL
  AND e."status" = 'DONE'
  AND e."type"::text = m.type
  AND (i."content" = m.label OR i."content" LIKE m.label || ' — %');
