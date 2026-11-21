-- Cycle de prospection sur 3 semaines, 3 mails par semaine (9 mails) : cinq relances de plus (Mail 4 à Mail 8), valables pour tous les
-- Tiers, et la clôture élégante passe en Mail 9 (dernier mail). Rejouable sans effet (identifiants fixes, déplacement conditionnel).

INSERT INTO "EmailTemplate" ("id", "name", "channel", "volet", "subject", "body", "stage") VALUES
('fil-rouge-mail-4', 'Relance 3 · Exemple concret', 'EMAIL', 'SALES', 'Re : Le Chat GPT de votre site [Site]',
'Bonjour [Prénom],

Je reviens vers vous [Fil rouge] avec un exemple concret.

Sur [Entreprise], un client qui demande « [Question client] » doit aujourd''hui chercher seul dans le catalogue. Parcel lui répond comme le ferait votre meilleur vendeur, et l''amène au bon produit.

Voulez-vous que je vous montre ce que cela donne sur votre site ?

[Signature]', 'MAIL_4'),
('fil-rouge-mail-5', 'Relance 4 · Résultats', 'EMAIL', 'SALES', 'Re : Le Chat GPT de votre site [Site]',
'Bonjour [Prénom],

Un mot sur ce que nous mesurons chez nos clients : plus de visiteurs qui trouvent le bon produit, un taux de conversion qui monte, et un panier moyen plus élevé grâce aux bons accessoires proposés au bon moment.

Le test se juge sur vos propres chiffres. Avez-vous 15 minutes cette semaine pour en parler ?

[Signature]', 'MAIL_5'),
('fil-rouge-mail-6', 'Relance 5 · Installation', 'EMAIL', 'SALES', 'Re : Le Chat GPT de votre site [Site]',
'Bonjour [Prénom],

Je me permets de revenir vers vous [Fil rouge].

Une question revient souvent : « combien de travail de notre côté ? ». Très peu : Parcel se branche sur votre catalogue existant, sans développement, et nous nous occupons du paramétrage.

Si c''est plus simple, je peux vous envoyer les étapes par écrit.

[Signature]', 'MAIL_6'),
('fil-rouge-mail-7', 'Relance 6 · Bon interlocuteur', 'EMAIL', 'SALES', 'Re : Le Chat GPT de votre site [Site]',
'Bonjour [Prénom],

Je ne voudrais pas vous solliciter si vous n''êtes pas la bonne personne : qui s''occupe de l''expérience d''achat sur le site de [Entreprise] ?

Un simple nom me suffit, je m''adresserai directement à elle.

Merci d''avance,
[Signature]', 'MAIL_7'),
('fil-rouge-mail-8', 'Relance 7 · Vidéo', 'EMAIL', 'SALES', 'Re : Le Chat GPT de votre site [Site]',
'Bonjour [Prénom],

Plutôt qu''un rendez-vous, voici une autre option : une vidéo de 2 minutes qui montre Parcel en action sur un catalogue proche du vôtre.

Je vous l''envoie ?

[Signature]', 'MAIL_8')
ON CONFLICT ("id") DO NOTHING;

-- La clôture élégante devient le dernier mail du cycle.
UPDATE "EmailTemplate" SET "stage" = 'MAIL_9' WHERE "id" = 'seed-playbook-27' AND "stage" = 'MAIL_4';
