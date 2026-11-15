-- Agenda : catégorie (suivi de client, perso, sport) et couleur choisie par événement. Sans danger à rejouer.
ALTER TABLE "CalendarEntry" ADD COLUMN IF NOT EXISTS "category" TEXT;
ALTER TABLE "CalendarEntry" ADD COLUMN IF NOT EXISTS "color" TEXT;
