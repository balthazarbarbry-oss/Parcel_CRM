-- Cohérence entre les canaux : les relances, les scripts d'appel et le WhatsApp citent le contact précédent avec la personne
-- (variable [Fil rouge] : « suite à mon mail de mardi », « suite à mon appel d'hier » ; retirée proprement quand il n'y en a pas).
-- Seules les phrases d'origine sont remplacées (un modèle réécrit à la main sans elles n'est pas touché) ; rejouable sans effet.

-- Scripts d'appel : l'appel suit toujours un mail.
UPDATE "EmailTemplate" SET "body" = replace("body", 'Bonjour [Prénom], je vous appelle au sujet de [Entreprise]', 'Bonjour [Prénom], je vous appelle [Fil rouge] au sujet de [Entreprise]')
WHERE "channel" = 'CALL' AND "body" LIKE '%Bonjour [Prénom], je vous appelle au sujet de [Entreprise]%';
UPDATE "EmailTemplate" SET "body" = replace("body", 'je vous ai écrit il y a quelques jours au sujet de [Entreprise]', 'je vous appelle [Fil rouge] au sujet de [Entreprise]')
WHERE "channel" = 'CALL' AND "body" LIKE '%je vous ai écrit il y a quelques jours au sujet de [Entreprise]%';

-- Relance 1 (Mail 2) : elle cite l'appel ou le message de la veille.
UPDATE "EmailTemplate" SET "body" = replace("body", 'Je me permets de revenir vers vous.', 'Je me permets de revenir vers vous [Fil rouge].')
WHERE "stage" = 'MAIL_2' AND "body" LIKE '%Je me permets de revenir vers vous.%';
UPDATE "EmailTemplate" SET "body" = replace("body", 'Je me permets une relance rapide.', 'Je me permets une relance rapide, [Fil rouge].')
WHERE "stage" = 'MAIL_2' AND "body" LIKE '%Je me permets une relance rapide.%';
UPDATE "EmailTemplate" SET "body" = replace("body", 'Petite relance : ', 'Petite relance [Fil rouge] : ')
WHERE "stage" = 'MAIL_2' AND "body" LIKE '%Petite relance : %';

-- Relance LinkedIn : elle reprend le fil (mail, appel ou demande de connexion).
UPDATE "EmailTemplate" SET "body" = replace("body", 'Je me permets de remonter mon message.', 'Je reviens vers vous [Fil rouge].')
WHERE "stage" = 'LINKEDIN_2' AND "body" LIKE '%Je me permets de remonter mon message.%';

-- WhatsApp : jamais en premier, il cite le mail ou l'appel déjà passé.
UPDATE "EmailTemplate" SET "body" = replace("body", 'Bonjour [Prénom], [Mon prénom] de Parcel.', 'Bonjour [Prénom], [Mon prénom] de Parcel, [Fil rouge].')
WHERE "stage" = 'WHATSAPP_1' AND "body" LIKE '%Bonjour [Prénom], [Mon prénom] de Parcel.%';
UPDATE "EmailTemplate" SET "body" = replace("body", 'Je vous écris à propos de l''expérience d''achat', 'Je reviens vers vous [Fil rouge] à propos de l''expérience d''achat')
WHERE "stage" = 'WHATSAPP_1' AND "body" LIKE '%Je vous écris à propos de l''expérience d''achat%';
