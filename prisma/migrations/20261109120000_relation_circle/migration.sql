-- Cercle d'une relation (colonne de la page Relations : ESSEC, Etienne, Incubateur). Sans danger à rejouer.
ALTER TABLE "Relation" ADD COLUMN IF NOT EXISTS "circle" TEXT;
