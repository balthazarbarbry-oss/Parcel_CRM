-- Mentions légales lues depuis « À contacter » (email ou téléphone trouvé, ou rien). Idempotent.
ALTER TABLE "Company" ADD COLUMN IF NOT EXISTS "legalFound" BOOLEAN;
