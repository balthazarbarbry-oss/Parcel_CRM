-- Canal WhatsApp de prospection : type de tâche et canal de modèle. Idempotent.
ALTER TYPE "CalendarEntryType" ADD VALUE IF NOT EXISTS 'WHATSAPP';
ALTER TYPE "TemplateChannel" ADD VALUE IF NOT EXISTS 'WHATSAPP';
