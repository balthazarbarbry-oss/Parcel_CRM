-- Plus d'emojis dans le CRM : ce qui est déjà enregistré suit (les tâches de réponse restent reconnues, leur note commence par « Réponse reçue »).
UPDATE "CalendarEntry" SET "notes" = substr("notes", 3) WHERE "notes" LIKE '↩ %';
UPDATE "Interaction" SET "content" = regexp_replace("content", '^(👀|🔄|🤖|🔗) ', '') WHERE "content" ~ '^(👀|🔄|🤖|🔗) ';
