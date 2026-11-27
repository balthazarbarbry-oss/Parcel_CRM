-- Clients : « En attente de production » (Tier 1 et 2, entre Pilote et Déployé) et « En veille » (pas chaud, reprise de contact datée).
ALTER TYPE "PipelineStatus" ADD VALUE IF NOT EXISTS 'AWAITING_PRODUCTION' BEFORE 'DEPLOYMENT';
ALTER TYPE "PipelineStatus" ADD VALUE IF NOT EXISTS 'DORMANT' BEFORE 'ON_HOLD';
