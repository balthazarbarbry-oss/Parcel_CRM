-- « Proposition à envoyer » devient « En test » : étape flottante (le prospect teste le produit, appels et mails à la demande).
-- Les entreprises déjà dans cette étape, leur historique de statuts et les filtres enregistrés suivent le renommage.
ALTER TYPE "PipelineStatus" RENAME VALUE 'PROPOSAL_TO_SEND' TO 'TESTING';

-- Règles d'automatisation déclenchées par ce statut (« STATUS_CHANGED » sur « Proposition à envoyer »).
UPDATE "Rule" SET "value" = 'TESTING' WHERE "value" = 'PROPOSAL_TO_SEND';
UPDATE "Rule" SET "params" = replace("params"::text, 'PROPOSAL_TO_SEND', 'TESTING')::jsonb WHERE "params"::text LIKE '%PROPOSAL_TO_SEND%';

-- Vues enregistrées filtrées sur ce statut.
UPDATE "SavedView" SET "query" = replace("query", 'PROPOSAL_TO_SEND', 'TESTING') WHERE "query" LIKE '%PROPOSAL_TO_SEND%';
