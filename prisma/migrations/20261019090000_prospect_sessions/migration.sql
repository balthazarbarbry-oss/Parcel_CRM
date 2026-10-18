-- Sessions de prospection posées dans l'agenda (canal : CALL, EMAIL ou LINKEDIN) sur un événement « autre ».
ALTER TABLE "CalendarEntry" ADD COLUMN IF NOT EXISTS "session" TEXT;
