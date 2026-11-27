-- Clients (de « Call de démo planifié » au déploiement, « Chaud à recontacter », « En veille ») : plus de mails de suivi automatiques.
-- Les mails de suivi encore prévus sont annulés (statut « annulé », rien n'est supprimé). Restent : les réponses à un mail reçu,
-- le mail de confirmation et le récap de la démo, et la reprise de contact datée d'un client en pause (sa seule prochaine étape).
UPDATE "CalendarEntry" AS e
SET "status" = 'CANCELLED'
FROM "Company" AS c
WHERE e."companyId" = c."id"
  AND c."status"::text IN ('DEMO_SCHEDULED', 'AWAITING_TEST', 'TESTING', 'PILOT_1', 'PILOT_2', 'AWAITING_PRODUCTION', 'DEPLOYMENT', 'STANDBY', 'DORMANT')
  AND e."status" = 'PLANNED'
  AND e."type" IN ('EMAIL', 'FOLLOW_UP')
  AND COALESCE(e."notes", '') NOT LIKE 'Réponse reçue%'
  AND COALESCE(e."notes", '') NOT IN ('Envoyer le mail de confirmation de la démo', 'Envoyer le récap de la démo (et la proposition)')
  AND NOT (
    c."status"::text IN ('STANDBY', 'DORMANT')
    AND (COALESCE(e."notes", '') LIKE 'Recontacter (chaleur%' OR COALESCE(e."notes", '') LIKE 'Reprendre contact (client en veille)%' OR COALESCE(e."notes", '') LIKE 'Réveil%')
  );
