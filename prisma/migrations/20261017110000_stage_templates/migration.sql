-- Modèles de toutes les étapes du cycle (Gestion › Modèles, volet Sales) : prospection (Cold call, Mail 1, Cold call 2, Mail 2, Mail 3)
-- et clients (confirmation de démo, lancement de l'essai, suivi de l'essai, suivi du pilote, déploiement, réactivation), en mail, LinkedIn et cold call.
-- Les modèles de prospection s'adaptent au poste du contact avec [Accroche poste] et [Questions poste].
-- Idempotent : un modèle n'est ajouté que si aucun modèle du même nom n'existe déjà pour ce canal (un modèle supprimé ensuite ne revient pas).

INSERT INTO "EmailTemplate" ("id", "name", "channel", "volet", "subject", "body", "createdAt")
SELECT $t$seed-cold-call-call$t$, $t$Cold call$t$, 'CALL'::"TemplateChannel", 'SALES'::"Volet", $t$$t$, $t$Bonjour, [Mon prénom] de Parcel. Je souhaiterais parler à [Nom prospect], s'il vous plaît.

Bonjour [Prénom], je vous appelle au sujet de [Entreprise] : vous avez deux minutes ?

[Accroche poste]

Questions à poser :
[Questions poste]

Suite selon la réponse :
• Intéressé : proposer une démo de 20 minutes.
• « Envoyez-moi un mail » : noter « Veut un mail » (le Mail 1 part aujourd'hui).
• Pas le temps, pas intéressé : noter « Pas intéressé » (on revient dans 3 semaines).$t$, TIMESTAMP '2026-10-17 00:00:00' + INTERVAL '0 seconds'
WHERE NOT EXISTS (SELECT 1 FROM "EmailTemplate" WHERE "id" = $t$seed-cold-call-call$t$ OR ("name" = $t$Cold call$t$ AND "channel" = 'CALL' AND "volet" = 'SALES'));

INSERT INTO "EmailTemplate" ("id", "name", "channel", "volet", "subject", "body", "createdAt")
SELECT $t$seed-cold-call-linkedin$t$, $t$Cold call$t$, 'LINKEDIN'::"TemplateChannel", 'SALES'::"Volet", $t$$t$, $t$Bonjour [Prénom], j'ai essayé de vous joindre au sujet de [Entreprise]. [Accroche poste] Seriez-vous ouvert(e) à un court échange ?$t$, TIMESTAMP '2026-10-17 00:00:00' + INTERVAL '1 seconds'
WHERE NOT EXISTS (SELECT 1 FROM "EmailTemplate" WHERE "id" = $t$seed-cold-call-linkedin$t$ OR ("name" = $t$Cold call$t$ AND "channel" = 'LINKEDIN' AND "volet" = 'SALES'));

INSERT INTO "EmailTemplate" ("id", "name", "channel", "volet", "subject", "body", "createdAt")
SELECT $t$seed-mail-1-email$t$, $t$Mail 1$t$, 'EMAIL'::"TemplateChannel", 'SALES'::"Volet", $t$[Entreprise] × Parcel$t$, $t$Bonjour [Prénom],

[Accroche poste]

Je serais ravi de vous montrer Parcel en 20 minutes, directement sur le catalogue de [Entreprise] : [Lien Calendly]

Bien cordialement,
[Signature]$t$, TIMESTAMP '2026-10-17 00:00:00' + INTERVAL '2 seconds'
WHERE NOT EXISTS (SELECT 1 FROM "EmailTemplate" WHERE "id" = $t$seed-mail-1-email$t$ OR ("name" = $t$Mail 1$t$ AND "channel" = 'EMAIL' AND "volet" = 'SALES'));

INSERT INTO "EmailTemplate" ("id", "name", "channel", "volet", "subject", "body", "createdAt")
SELECT $t$seed-mail-1-linkedin$t$, $t$Mail 1$t$, 'LINKEDIN'::"TemplateChannel", 'SALES'::"Volet", $t$$t$, $t$Bonjour [Prénom], je viens de vous écrire par mail au sujet de [Entreprise]. [Accroche poste] Au plaisir d'échanger !$t$, TIMESTAMP '2026-10-17 00:00:00' + INTERVAL '3 seconds'
WHERE NOT EXISTS (SELECT 1 FROM "EmailTemplate" WHERE "id" = $t$seed-mail-1-linkedin$t$ OR ("name" = $t$Mail 1$t$ AND "channel" = 'LINKEDIN' AND "volet" = 'SALES'));

INSERT INTO "EmailTemplate" ("id", "name", "channel", "volet", "subject", "body", "createdAt")
SELECT $t$seed-cold-call-2-call$t$, $t$Cold call 2$t$, 'CALL'::"TemplateChannel", 'SALES'::"Volet", $t$$t$, $t$Bonjour, [Mon prénom] de Parcel. Je souhaiterais parler à [Nom prospect], s'il vous plaît.

Bonjour [Prénom], je vous ai écrit il y a quelques jours au sujet de [Entreprise] : avez-vous eu l'occasion de lire mon mail ?

[Accroche poste]

Questions à poser :
[Questions poste]

Objectif : décrocher une démo de 20 minutes. Sinon : « Veut un mail » (le Mail 2 part aujourd'hui) ou « Pas intéressé » (retour dans 3 semaines).$t$, TIMESTAMP '2026-10-17 00:00:00' + INTERVAL '4 seconds'
WHERE NOT EXISTS (SELECT 1 FROM "EmailTemplate" WHERE "id" = $t$seed-cold-call-2-call$t$ OR ("name" = $t$Cold call 2$t$ AND "channel" = 'CALL' AND "volet" = 'SALES'));

INSERT INTO "EmailTemplate" ("id", "name", "channel", "volet", "subject", "body", "createdAt")
SELECT $t$seed-cold-call-2-linkedin$t$, $t$Cold call 2$t$, 'LINKEDIN'::"TemplateChannel", 'SALES'::"Volet", $t$$t$, $t$Bonjour [Prénom], j'ai essayé de vous rappeler au sujet de [Entreprise], sans réussir à vous joindre. Auriez-vous 20 minutes pour une démo de Parcel ? [Lien Calendly]$t$, TIMESTAMP '2026-10-17 00:00:00' + INTERVAL '5 seconds'
WHERE NOT EXISTS (SELECT 1 FROM "EmailTemplate" WHERE "id" = $t$seed-cold-call-2-linkedin$t$ OR ("name" = $t$Cold call 2$t$ AND "channel" = 'LINKEDIN' AND "volet" = 'SALES'));

INSERT INTO "EmailTemplate" ("id", "name", "channel", "volet", "subject", "body", "createdAt")
SELECT $t$seed-mail-2-email$t$, $t$Mail 2$t$, 'EMAIL'::"TemplateChannel", 'SALES'::"Volet", $t$Re : [Entreprise] × Parcel$t$, $t$Bonjour [Prénom],

Je me permets de revenir vers vous suite à mon précédent message.

[Accroche poste]

Auriez-vous 20 minutes cette semaine ou la suivante ? [Lien Calendly]

Bien cordialement,
[Signature]$t$, TIMESTAMP '2026-10-17 00:00:00' + INTERVAL '6 seconds'
WHERE NOT EXISTS (SELECT 1 FROM "EmailTemplate" WHERE "id" = $t$seed-mail-2-email$t$ OR ("name" = $t$Mail 2$t$ AND "channel" = 'EMAIL' AND "volet" = 'SALES'));

INSERT INTO "EmailTemplate" ("id", "name", "channel", "volet", "subject", "body", "createdAt")
SELECT $t$seed-mail-2-linkedin$t$, $t$Mail 2$t$, 'LINKEDIN'::"TemplateChannel", 'SALES'::"Volet", $t$$t$, $t$Bonjour [Prénom], je me permets de revenir vers vous : avez-vous vu mon mail au sujet de [Entreprise] ? Je serais ravi de vous montrer Parcel en 20 minutes.$t$, TIMESTAMP '2026-10-17 00:00:00' + INTERVAL '7 seconds'
WHERE NOT EXISTS (SELECT 1 FROM "EmailTemplate" WHERE "id" = $t$seed-mail-2-linkedin$t$ OR ("name" = $t$Mail 2$t$ AND "channel" = 'LINKEDIN' AND "volet" = 'SALES'));

INSERT INTO "EmailTemplate" ("id", "name", "channel", "volet", "subject", "body", "createdAt")
SELECT $t$seed-mail-3-email$t$, $t$Mail 3$t$, 'EMAIL'::"TemplateChannel", 'SALES'::"Volet", $t$Re : [Entreprise] × Parcel$t$, $t$Bonjour [Prénom],

Dernier message de ma part pour ne pas vous importuner : si le sujet n'est pas une priorité pour [Entreprise] aujourd'hui, je le comprends tout à fait.

S'il revient sur la table, je reste disponible pour une démo de 20 minutes : [Lien Calendly]

Belle journée,
[Signature]$t$, TIMESTAMP '2026-10-17 00:00:00' + INTERVAL '8 seconds'
WHERE NOT EXISTS (SELECT 1 FROM "EmailTemplate" WHERE "id" = $t$seed-mail-3-email$t$ OR ("name" = $t$Mail 3$t$ AND "channel" = 'EMAIL' AND "volet" = 'SALES'));

INSERT INTO "EmailTemplate" ("id", "name", "channel", "volet", "subject", "body", "createdAt")
SELECT $t$seed-mail-3-linkedin$t$, $t$Mail 3$t$, 'LINKEDIN'::"TemplateChannel", 'SALES'::"Volet", $t$$t$, $t$Bonjour [Prénom], dernier petit message de ma part : si le sujet revient pour [Entreprise], je reste disponible. Belle journée !$t$, TIMESTAMP '2026-10-17 00:00:00' + INTERVAL '9 seconds'
WHERE NOT EXISTS (SELECT 1 FROM "EmailTemplate" WHERE "id" = $t$seed-mail-3-linkedin$t$ OR ("name" = $t$Mail 3$t$ AND "channel" = 'LINKEDIN' AND "volet" = 'SALES'));

INSERT INTO "EmailTemplate" ("id", "name", "channel", "volet", "subject", "body", "createdAt")
SELECT $t$seed-confirmation-de-demo-email$t$, $t$Confirmation de démo$t$, 'EMAIL'::"TemplateChannel", 'SALES'::"Volet", $t$Confirmation de notre démo Parcel$t$, $t$Bonjour [Prénom],

Je vous confirme notre rendez-vous pour la démo de Parcel. L'invitation avec le lien de visio vous a été envoyée.

Si la date ne vous convient plus, dites-le-moi et nous trouverons un autre créneau.

À très vite,
[Signature]$t$, TIMESTAMP '2026-10-17 00:00:00' + INTERVAL '10 seconds'
WHERE NOT EXISTS (SELECT 1 FROM "EmailTemplate" WHERE "id" = $t$seed-confirmation-de-demo-email$t$ OR ("name" = $t$Confirmation de démo$t$ AND "channel" = 'EMAIL' AND "volet" = 'SALES'));

INSERT INTO "EmailTemplate" ("id", "name", "channel", "volet", "subject", "body", "createdAt")
SELECT $t$seed-confirmation-de-demo-linkedin$t$, $t$Confirmation de démo$t$, 'LINKEDIN'::"TemplateChannel", 'SALES'::"Volet", $t$$t$, $t$Bonjour [Prénom], juste un petit message pour confirmer notre démo prévue prochainement. N'hésitez pas si vous avez besoin de changer l'horaire !$t$, TIMESTAMP '2026-10-17 00:00:00' + INTERVAL '11 seconds'
WHERE NOT EXISTS (SELECT 1 FROM "EmailTemplate" WHERE "id" = $t$seed-confirmation-de-demo-linkedin$t$ OR ("name" = $t$Confirmation de démo$t$ AND "channel" = 'LINKEDIN' AND "volet" = 'SALES'));

INSERT INTO "EmailTemplate" ("id", "name", "channel", "volet", "subject", "body", "createdAt")
SELECT $t$seed-confirmation-de-demo-call$t$, $t$Confirmation de démo$t$, 'CALL'::"TemplateChannel", 'SALES'::"Volet", $t$$t$, $t$Bonjour [Prénom], [Signature] de Parcel. Je vous appelle pour confirmer notre démo.

• Le créneau vous convient toujours ?
• Qui sera présent de votre côté ?
• Des points précis à voir en priorité ?$t$, TIMESTAMP '2026-10-17 00:00:00' + INTERVAL '12 seconds'
WHERE NOT EXISTS (SELECT 1 FROM "EmailTemplate" WHERE "id" = $t$seed-confirmation-de-demo-call$t$ OR ("name" = $t$Confirmation de démo$t$ AND "channel" = 'CALL' AND "volet" = 'SALES'));

INSERT INTO "EmailTemplate" ("id", "name", "channel", "volet", "subject", "body", "createdAt")
SELECT $t$seed-lancement-de-l-essai-email$t$, $t$Lancement de l'essai$t$, 'EMAIL'::"TemplateChannel", 'SALES'::"Volet", $t$Lancement de votre essai de Parcel$t$, $t$Bonjour [Prénom],

Suite à notre démo, je vous propose de lancer l'essai de Parcel sur [Entreprise] : l'installation prend quelques minutes, et je vous accompagne pour les premiers réglages.

Quand pouvons-nous le démarrer ensemble ?

Bien cordialement,
[Signature]$t$, TIMESTAMP '2026-10-17 00:00:00' + INTERVAL '13 seconds'
WHERE NOT EXISTS (SELECT 1 FROM "EmailTemplate" WHERE "id" = $t$seed-lancement-de-l-essai-email$t$ OR ("name" = $t$Lancement de l'essai$t$ AND "channel" = 'EMAIL' AND "volet" = 'SALES'));

INSERT INTO "EmailTemplate" ("id", "name", "channel", "volet", "subject", "body", "createdAt")
SELECT $t$seed-lancement-de-l-essai-linkedin$t$, $t$Lancement de l'essai$t$, 'LINKEDIN'::"TemplateChannel", 'SALES'::"Volet", $t$$t$, $t$Bonjour [Prénom], suite à notre démo, on lance l'essai de Parcel sur [Entreprise] ? Dites-moi le moment qui vous arrange, je vous accompagne pour l'installation.$t$, TIMESTAMP '2026-10-17 00:00:00' + INTERVAL '14 seconds'
WHERE NOT EXISTS (SELECT 1 FROM "EmailTemplate" WHERE "id" = $t$seed-lancement-de-l-essai-linkedin$t$ OR ("name" = $t$Lancement de l'essai$t$ AND "channel" = 'LINKEDIN' AND "volet" = 'SALES'));

INSERT INTO "EmailTemplate" ("id", "name", "channel", "volet", "subject", "body", "createdAt")
SELECT $t$seed-lancement-de-l-essai-call$t$, $t$Lancement de l'essai$t$, 'CALL'::"TemplateChannel", 'SALES'::"Volet", $t$$t$, $t$Bonjour [Prénom], [Signature] de Parcel. Je vous appelle pour lancer votre essai.

• Qui installe Parcel de votre côté (accès au site) ?
• Quelle date de démarrage ?
• Sur quels produits ou quelles pages commencer ?
• Comment mesurerons-nous le résultat ?$t$, TIMESTAMP '2026-10-17 00:00:00' + INTERVAL '15 seconds'
WHERE NOT EXISTS (SELECT 1 FROM "EmailTemplate" WHERE "id" = $t$seed-lancement-de-l-essai-call$t$ OR ("name" = $t$Lancement de l'essai$t$ AND "channel" = 'CALL' AND "volet" = 'SALES'));

INSERT INTO "EmailTemplate" ("id", "name", "channel", "volet", "subject", "body", "createdAt")
SELECT $t$seed-suivi-de-l-essai-email$t$, $t$Suivi de l'essai$t$, 'EMAIL'::"TemplateChannel", 'SALES'::"Volet", $t$Où en êtes-vous de votre essai de Parcel ?$t$, $t$Bonjour [Prénom],

Je prends de vos nouvelles pour savoir comment se passe votre essai de Parcel chez [Entreprise] : avez-vous pu le prendre en main ? Y a-t-il des points à éclaircir ou un réglage à faire ensemble ?

Je reste disponible pour un point rapide quand cela vous arrange.

Bien cordialement,
[Signature]$t$, TIMESTAMP '2026-10-17 00:00:00' + INTERVAL '16 seconds'
WHERE NOT EXISTS (SELECT 1 FROM "EmailTemplate" WHERE "id" = $t$seed-suivi-de-l-essai-email$t$ OR ("name" = $t$Suivi de l'essai$t$ AND "channel" = 'EMAIL' AND "volet" = 'SALES'));

INSERT INTO "EmailTemplate" ("id", "name", "channel", "volet", "subject", "body", "createdAt")
SELECT $t$seed-suivi-de-l-essai-linkedin$t$, $t$Suivi de l'essai$t$, 'LINKEDIN'::"TemplateChannel", 'SALES'::"Volet", $t$$t$, $t$Bonjour [Prénom], je prends de vos nouvelles sur votre essai de Parcel : tout se passe bien ? Dites-moi si je peux vous aider sur un point !$t$, TIMESTAMP '2026-10-17 00:00:00' + INTERVAL '17 seconds'
WHERE NOT EXISTS (SELECT 1 FROM "EmailTemplate" WHERE "id" = $t$seed-suivi-de-l-essai-linkedin$t$ OR ("name" = $t$Suivi de l'essai$t$ AND "channel" = 'LINKEDIN' AND "volet" = 'SALES'));

INSERT INTO "EmailTemplate" ("id", "name", "channel", "volet", "subject", "body", "createdAt")
SELECT $t$seed-suivi-de-l-essai-call$t$, $t$Suivi de l'essai$t$, 'CALL'::"TemplateChannel", 'SALES'::"Volet", $t$$t$, $t$Bonjour [Prénom], [Signature] de Parcel. Je vous appelle pour faire le point sur votre essai.

• Comment se passe la prise en main ?
• Des questions ou des blocages ?
• Ce qui reste à voir avant de passer au pilote (équipe, budget, calendrier) ?
• Prochain point : quand ?$t$, TIMESTAMP '2026-10-17 00:00:00' + INTERVAL '18 seconds'
WHERE NOT EXISTS (SELECT 1 FROM "EmailTemplate" WHERE "id" = $t$seed-suivi-de-l-essai-call$t$ OR ("name" = $t$Suivi de l'essai$t$ AND "channel" = 'CALL' AND "volet" = 'SALES'));

INSERT INTO "EmailTemplate" ("id", "name", "channel", "volet", "subject", "body", "createdAt")
SELECT $t$seed-suivi-du-pilote-email$t$, $t$Suivi du pilote$t$, 'EMAIL'::"TemplateChannel", 'SALES'::"Volet", $t$Point sur le pilote Parcel chez [Entreprise]$t$, $t$Bonjour [Prénom],

Je fais un point sur le pilote de Parcel chez [Entreprise] : comment se passent ces premières semaines ? Avez-vous des retours de votre équipe ou des réglages à faire ?

Je vous propose un court point pour regarder les résultats ensemble.

Bien cordialement,
[Signature]$t$, TIMESTAMP '2026-10-17 00:00:00' + INTERVAL '19 seconds'
WHERE NOT EXISTS (SELECT 1 FROM "EmailTemplate" WHERE "id" = $t$seed-suivi-du-pilote-email$t$ OR ("name" = $t$Suivi du pilote$t$ AND "channel" = 'EMAIL' AND "volet" = 'SALES'));

INSERT INTO "EmailTemplate" ("id", "name", "channel", "volet", "subject", "body", "createdAt")
SELECT $t$seed-suivi-du-pilote-linkedin$t$, $t$Suivi du pilote$t$, 'LINKEDIN'::"TemplateChannel", 'SALES'::"Volet", $t$$t$, $t$Bonjour [Prénom], un petit point sur le pilote Parcel : tout se passe bien ? On regarde les premiers résultats ensemble ?$t$, TIMESTAMP '2026-10-17 00:00:00' + INTERVAL '20 seconds'
WHERE NOT EXISTS (SELECT 1 FROM "EmailTemplate" WHERE "id" = $t$seed-suivi-du-pilote-linkedin$t$ OR ("name" = $t$Suivi du pilote$t$ AND "channel" = 'LINKEDIN' AND "volet" = 'SALES'));

INSERT INTO "EmailTemplate" ("id", "name", "channel", "volet", "subject", "body", "createdAt")
SELECT $t$seed-suivi-du-pilote-call$t$, $t$Suivi du pilote$t$, 'CALL'::"TemplateChannel", 'SALES'::"Volet", $t$$t$, $t$Bonjour [Prénom], [Signature] de Parcel. Je vous appelle pour faire le point sur le pilote.

• Premiers résultats (conversations, ventes, questions posées)
• Retours de votre équipe
• Réglages à faire
• Étape suivante : élargir le pilote ou passer en déploiement ?$t$, TIMESTAMP '2026-10-17 00:00:00' + INTERVAL '21 seconds'
WHERE NOT EXISTS (SELECT 1 FROM "EmailTemplate" WHERE "id" = $t$seed-suivi-du-pilote-call$t$ OR ("name" = $t$Suivi du pilote$t$ AND "channel" = 'CALL' AND "volet" = 'SALES'));

INSERT INTO "EmailTemplate" ("id", "name", "channel", "volet", "subject", "body", "createdAt")
SELECT $t$seed-suivi-de-deploiement-email$t$, $t$Suivi de déploiement$t$, 'EMAIL'::"TemplateChannel", 'SALES'::"Volet", $t$Point sur le déploiement pour [Entreprise]$t$, $t$Bonjour [Prénom],

Je fais un point rapide sur le déploiement de Parcel pour [Entreprise] : tout se passe-t-il bien de votre côté ? Y a-t-il des points à débloquer ?

Je reste à votre disposition.

Bien cordialement,
[Signature]$t$, TIMESTAMP '2026-10-17 00:00:00' + INTERVAL '22 seconds'
WHERE NOT EXISTS (SELECT 1 FROM "EmailTemplate" WHERE "id" = $t$seed-suivi-de-deploiement-email$t$ OR ("name" = $t$Suivi de déploiement$t$ AND "channel" = 'EMAIL' AND "volet" = 'SALES'));

INSERT INTO "EmailTemplate" ("id", "name", "channel", "volet", "subject", "body", "createdAt")
SELECT $t$seed-suivi-de-deploiement-linkedin$t$, $t$Suivi de déploiement$t$, 'LINKEDIN'::"TemplateChannel", 'SALES'::"Volet", $t$$t$, $t$Bonjour [Prénom], un petit point sur le déploiement : tout se passe bien de votre côté ? Je reste dispo au besoin.$t$, TIMESTAMP '2026-10-17 00:00:00' + INTERVAL '23 seconds'
WHERE NOT EXISTS (SELECT 1 FROM "EmailTemplate" WHERE "id" = $t$seed-suivi-de-deploiement-linkedin$t$ OR ("name" = $t$Suivi de déploiement$t$ AND "channel" = 'LINKEDIN' AND "volet" = 'SALES'));

INSERT INTO "EmailTemplate" ("id", "name", "channel", "volet", "subject", "body", "createdAt")
SELECT $t$seed-suivi-de-deploiement-call$t$, $t$Suivi de déploiement$t$, 'CALL'::"TemplateChannel", 'SALES'::"Volet", $t$$t$, $t$Bonjour [Prénom], [Signature] de Parcel. Je fais un point sur le déploiement :

• Où en êtes-vous ?
• Des blocages à lever ?
• Prochain point à planifier$t$, TIMESTAMP '2026-10-17 00:00:00' + INTERVAL '24 seconds'
WHERE NOT EXISTS (SELECT 1 FROM "EmailTemplate" WHERE "id" = $t$seed-suivi-de-deploiement-call$t$ OR ("name" = $t$Suivi de déploiement$t$ AND "channel" = 'CALL' AND "volet" = 'SALES'));

INSERT INTO "EmailTemplate" ("id", "name", "channel", "volet", "subject", "body", "createdAt")
SELECT $t$seed-reactivation-email$t$, $t$Réactivation$t$, 'EMAIL'::"TemplateChannel", 'SALES'::"Volet", $t$Des nouvelles de Parcel pour [Entreprise]$t$, $t$Bonjour [Prénom],

Nous avions échangé il y a quelque temps au sujet de Parcel. Beaucoup de choses ont avancé de notre côté et je me suis dit que cela pourrait valoir un nouveau point pour [Entreprise].

Seriez-vous disponible pour un court échange ?

Bien cordialement,
[Signature]$t$, TIMESTAMP '2026-10-17 00:00:00' + INTERVAL '25 seconds'
WHERE NOT EXISTS (SELECT 1 FROM "EmailTemplate" WHERE "id" = $t$seed-reactivation-email$t$ OR ("name" = $t$Réactivation$t$ AND "channel" = 'EMAIL' AND "volet" = 'SALES'));

INSERT INTO "EmailTemplate" ("id", "name", "channel", "volet", "subject", "body", "createdAt")
SELECT $t$seed-reactivation-linkedin$t$, $t$Réactivation$t$, 'LINKEDIN'::"TemplateChannel", 'SALES'::"Volet", $t$$t$, $t$Bonjour [Prénom], nous avions échangé il y a quelque temps. Beaucoup de choses ont avancé chez Parcel : seriez-vous partant pour un court point ?$t$, TIMESTAMP '2026-10-17 00:00:00' + INTERVAL '26 seconds'
WHERE NOT EXISTS (SELECT 1 FROM "EmailTemplate" WHERE "id" = $t$seed-reactivation-linkedin$t$ OR ("name" = $t$Réactivation$t$ AND "channel" = 'LINKEDIN' AND "volet" = 'SALES'));

INSERT INTO "EmailTemplate" ("id", "name", "channel", "volet", "subject", "body", "createdAt")
SELECT $t$seed-reactivation-call$t$, $t$Réactivation$t$, 'CALL'::"TemplateChannel", 'SALES'::"Volet", $t$$t$, $t$Bonjour [Prénom], [Signature] de Parcel. Nous avions échangé il y a quelque temps.

• Où en est votre réflexion sur le sujet ?
• Qu'est-ce qui avait bloqué ?
• Proposer un court point pour présenter les nouveautés$t$, TIMESTAMP '2026-10-17 00:00:00' + INTERVAL '27 seconds'
WHERE NOT EXISTS (SELECT 1 FROM "EmailTemplate" WHERE "id" = $t$seed-reactivation-call$t$ OR ("name" = $t$Réactivation$t$ AND "channel" = 'CALL' AND "volet" = 'SALES'));
