-- Statut « En veille » : client chaud (après le call de démo) qui n'est pas un sujet tout de suite ; il reste dans Clients et se réveille à la date choisie.
ALTER TYPE "PipelineStatus" ADD VALUE IF NOT EXISTS 'STANDBY' AFTER 'DEPLOYMENT';
