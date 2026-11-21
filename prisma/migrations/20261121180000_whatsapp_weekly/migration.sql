-- Cadence de 3 semaines : 2 appels et 1 WhatsApp par semaine. Deux messages WhatsApp de plus (WhatsApp 2 et 3), valables pour tous
-- les Tiers ; un appel sans script à lui reprend celui de l'appel d'avant (Cold call 2). Rejouable sans effet (identifiants fixes).

INSERT INTO "EmailTemplate" ("id", "name", "channel", "volet", "subject", "body", "stage") VALUES
('whatsapp-2', 'WhatsApp 2 · Relance', 'WHATSAPP', 'SALES', '',
'Bonjour [Prénom], [Mon prénom] de Parcel, [Fil rouge]. Je me permets de vous écrire ici, c''est souvent plus simple : auriez-vous 15 minutes cette semaine ? Je vous montre directement ce que Parcel donnerait sur [Site]. Bonne journée !', 'WHATSAPP_2'),
('whatsapp-3', 'WhatsApp 3 · Dernier message', 'WHATSAPP', 'SALES', '',
'Bonjour [Prénom], [Mon prénom] de Parcel, [Fil rouge]. Dernier petit message de ma part : si le sujet n''est pas pour vous en ce moment, aucun souci, dites-le-moi simplement. Sinon, 15 minutes suffisent pour vous montrer Parcel sur [Site]. Bonne journée !', 'WHATSAPP_3')
ON CONFLICT ("id") DO NOTHING;
