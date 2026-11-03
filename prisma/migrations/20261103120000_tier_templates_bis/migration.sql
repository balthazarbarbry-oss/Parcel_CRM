-- Variantes « Bis » des modèles de prospection de chaque Tier (d'après la séquence Manucurist, rendue générique) : Mail 1 à Relance 2,
-- LinkedIn 1 à 3 (pas de LinkedIn 3 pour le Tier 3), WhatsApp, et un dernier message WhatsApp rangé « Sans étape ».
-- Le modèle principal de chaque étape reste proposé d'office (templateScore) ; la variante Bis se choisit dans la liste.
-- Les marqueurs [Besoin], [Produit A], [Produit B], [Question client], [Type de produits] sont remplis par l'IA d'après le site (lib/pitchVars).
INSERT INTO "EmailTemplate" ("id", "name", "channel", "volet", "subject", "body", "stage", "tiers") VALUES
('tier-t1-linkedin-1-bis', 'LinkedIn 1 Bis (premier message) · Tier 1', 'LINKEDIN', 'SALES', '', 'Bonjour [Prénom],

Je vous contacte au sujet de l''expérience d''achat sur le site de [Entreprise].

Quand on cherche [Besoin], choisir entre [Produit A] et [Produit B] n''a rien d''évident sans conseil. Beaucoup renoncent à ce stade : 74 % des consommateurs ont déjà abandonné un panier faute de savoir quel produit choisir (étude Accenture).

Habitués à obtenir une réponse immédiate à leurs questions, les clients ne prennent plus le temps de lire les fiches produit. Ils demandent conseil à une IA, au risque d''acheter ailleurs, surtout avec l''arrivée de ChatGPT Ads.

Avec Parcel, vous offrez à vos clients les conseils d''un vendeur spécialisé, directement sur votre site. Mieux accompagnés, ils achètent davantage : +20 % de taux de conversion.

Auriez-vous 20 minutes pour une démonstration ?

[Mon prénom]', 'LINKEDIN_1', ARRAY['T1']::TEXT[]),
('tier-t1-linkedin-2-bis', 'Relance LinkedIn 1 Bis · Tier 1', 'LINKEDIN', 'SALES', '', 'Bonjour [Prénom],

Quand on cherche [Besoin], on repart rarement avec un seul produit. Encore faut-il savoir lesquels associer parmi les [Nombre de produits] références de votre catalogue.

Le vendeur IA Parcel ne s''arrête pas à l''article recherché : il part du projet du client et lui propose les produits qui y répondent, en expliquant pourquoi. Résultat : un panier moyen plus élevé.

Je vous propose de vous montrer, en 20 minutes, comment il guide vos clients dans leurs choix sur votre site. Pour que vous puissiez le tester et vous faire votre propre avis, le premier mois vous est offert.

[Mon prénom]', 'LINKEDIN_2', ARRAY['T1']::TEXT[]),
('tier-t1-linkedin-3-bis', 'Relance LinkedIn 2 Bis · Tier 1', 'LINKEDIN', 'SALES', '', 'Bonjour [Prénom],

Le vendeur IA Parcel décharge aussi votre service client : à partir de vos propres contenus, il répond jour et nuit aux questions sur la livraison et les retours, mais aussi à des questions comme « [Question client] ».

Pour ne pas vous relancer inutilement, un simple chiffre en réponse me suffit :
1. Cela m''intéresse, parlons-en.
2. Je ne suis pas le bon interlocuteur, contactez plutôt : …
3. Revenez vers moi dans quelques mois (idéalement en : …).
4. Cela ne m''intéresse pas.

Bien à vous,
[Mon prénom]', 'LINKEDIN_3', ARRAY['T1']::TEXT[]),
('tier-t1-mail-1-bis', 'Mail 1 Bis (premier contact) · Tier 1', 'EMAIL', 'SALES', 'Prise de contact : [Entreprise] x Parcel', 'Bonjour [Prénom],

Je vous contacte au sujet de l''expérience d''achat sur le site de [Entreprise].

Quand on cherche [Besoin], choisir entre [Produit A] et [Produit B] n''a rien d''évident sans conseil.

Face à ce genre d''hésitation, beaucoup renoncent : selon une étude Accenture, 74 % des consommateurs ont déjà abandonné un panier faute de savoir quel produit choisir.

Avec Parcel, un vendeur IA accompagne vos clients directement sur votre site :
• il leur pose les questions qu''un conseiller poserait sur leur situation ;
• il les oriente vers le produit adapté, en expliquant pourquoi ;
• il conseille comme en boutique, mais à toute heure.

Ce que vous y gagnez :
• des clients qui ne partent plus demander conseil à une IA, au risque d''acheter ailleurs, surtout avec l''arrivée de ChatGPT Ads ;
• +20 % de taux de conversion ;
• une intégration à votre site, sans refonte.

Je vous propose une démonstration de notre solution. Cela vous intéresserait-il ?

Bien à vous,', 'MAIL_1', ARRAY['T1']::TEXT[]),
('tier-t1-mail-2-bis', 'Relance 1 Bis · Tier 1', 'EMAIL', 'SALES', 'Re : Prise de contact : [Entreprise] x Parcel', 'Bonjour [Prénom],

Quand on cherche [Besoin], on repart rarement avec un seul produit. Encore faut-il savoir lesquels associer parmi les [Nombre de produits] références de votre catalogue.

Avec Parcel, un vendeur IA aide vos clients à composer leur panier, directement sur votre site :
• il part du projet du client, pas seulement de l''article recherché ;
• il lui propose les produits qui complètent son choix, en expliquant pourquoi ;
• il suit vos règles de mise en avant : nouveautés, produits phares, déstockage.

Ce que vous y gagnez :
• un panier moyen plus élevé ;
• des recommandations alignées sur vos priorités commerciales ;
• un tableau de bord qui vous montre ce que vos clients demandent avec leurs propres mots, et les questions restées sans produit adapté.

Pour que vous puissiez tester le vendeur IA Parcel sur votre site et vous faire votre propre avis, le premier mois vous est offert. Auriez-vous une disponibilité pour que je vous présente concrètement son fonctionnement ?

Bien à vous,', 'MAIL_2', ARRAY['T1']::TEXT[]),
('tier-t1-mail-3-bis', 'Relance 2 Bis · Tier 1', 'EMAIL', 'SALES', 'Re : Prise de contact : [Entreprise] x Parcel', 'Bonjour [Prénom],

Après l''achat aussi, vos clients ont des questions : « Quand vais-je recevoir ma commande ? », « Puis-je retourner un produit déjà ouvert ? », « Comment bien utiliser ce produit ? ».

Avec Parcel, un vendeur IA y répond jour et nuit, avant qu''elles n''arrivent à votre équipe, à partir de vos propres contenus : conditions de livraison, politique de retour, fiches produit, conseils d''utilisation.

Ce que vous y gagnez :
• un service client libéré des questions qui reviennent sans cesse ;
• des réponses immédiates, même le soir et le week-end.

Pour ne pas vous relancer inutilement, un simple chiffre en réponse me suffit :
1. Cela m''intéresse, parlons-en.
2. Je ne suis pas le bon interlocuteur, contactez plutôt : …
3. Revenez vers moi dans quelques mois (idéalement en : …).
4. Cela ne m''intéresse pas.

Bien à vous,', 'MAIL_3', ARRAY['T1']::TEXT[]),
('tier-t1-whatsapp-1-bis', 'WhatsApp Bis (premier contact) · Tier 1', 'WHATSAPP', 'SALES', '', 'Bonjour [Prénom],

Je vous écris à propos de l''expérience d''achat sur le site de [Entreprise].

Prenons un client qui arrive avec une question simple : « [Question client] ». En boutique, un vendeur y répond en deux questions. En ligne, il doit choisir seul parmi vos [Type de produits].

J''ai cofondé Parcel, un vendeur IA qui s''intègre à votre site sans refonte : il comprend la question du client, lui pose les bonnes questions et l''oriente vers le produit adapté. Résultat : +20 % de taux de conversion.

Une démonstration vous intéresserait-elle ?

[Signature]', 'WHATSAPP_1', ARRAY['T1']::TEXT[]),
('tier-t1-whatsapp-2-bis', 'WhatsApp 2 Bis (dernier message) · Tier 1', 'WHATSAPP', 'SALES', '', 'Bonjour [Prénom],

Pour que vous puissiez juger par vous-même, le premier mois du vendeur IA Parcel est offert. L''intégration se fait sans refonte du site.

C''est mon dernier message à ce sujet. Si l''essai vous tente, répondez simplement « oui » et je vous accompagne pour l''installation.

Bonne journée,
[Signature]', NULL, ARRAY['T1']::TEXT[]),
('tier-t2-linkedin-1-bis', 'LinkedIn 1 Bis (premier message) · Tier 2', 'LINKEDIN', 'SALES', '', 'Bonjour [Prénom],

Je vous contacte au sujet de l''expérience d''achat sur le site de [Entreprise].

Quand on cherche [Besoin], choisir entre [Produit A] et [Produit B] n''a rien d''évident sans conseil. Beaucoup renoncent à ce stade : 74 % des consommateurs ont déjà abandonné un panier faute de savoir quel produit choisir (étude Accenture).

Habitués à obtenir une réponse immédiate à leurs questions, les clients ne prennent plus le temps de lire les fiches produit. Ils demandent conseil à une IA, au risque d''acheter ailleurs, surtout avec l''arrivée de ChatGPT Ads.

Avec Parcel, vous offrez à vos clients les conseils d''un vendeur spécialisé, directement sur votre site. Mieux accompagnés, ils achètent davantage : +20 % de taux de conversion.

Auriez-vous 20 minutes pour une démonstration ?

[Mon prénom]', 'LINKEDIN_1', ARRAY['T2']::TEXT[]),
('tier-t2-linkedin-2-bis', 'Relance LinkedIn 1 Bis · Tier 2', 'LINKEDIN', 'SALES', '', 'Bonjour [Prénom],

Quand on cherche [Besoin], on repart rarement avec un seul produit. Encore faut-il savoir lesquels associer parmi les [Nombre de produits] références de votre catalogue.

Le vendeur IA Parcel ne s''arrête pas à l''article recherché : il part du projet du client et lui propose les produits qui y répondent, en expliquant pourquoi. Résultat : un panier moyen plus élevé.

Je vous propose de vous montrer, en 20 minutes, comment il guide vos clients dans leurs choix sur votre site. Pour que vous puissiez le tester et vous faire votre propre avis, le premier mois vous est offert.

[Mon prénom]', 'LINKEDIN_2', ARRAY['T2']::TEXT[]),
('tier-t2-linkedin-3-bis', 'Relance LinkedIn 2 Bis · Tier 2', 'LINKEDIN', 'SALES', '', 'Bonjour [Prénom],

Le vendeur IA Parcel décharge aussi votre service client : à partir de vos propres contenus, il répond jour et nuit aux questions sur la livraison et les retours, mais aussi à des questions comme « [Question client] ».

Pour ne pas vous relancer inutilement, un simple chiffre en réponse me suffit :
1. Cela m''intéresse, parlons-en.
2. Je ne suis pas le bon interlocuteur, contactez plutôt : …
3. Revenez vers moi dans quelques mois (idéalement en : …).
4. Cela ne m''intéresse pas.

Bien à vous,
[Mon prénom]', 'LINKEDIN_3', ARRAY['T2']::TEXT[]),
('tier-t2-mail-1-bis', 'Mail 1 Bis (premier contact) · Tier 2', 'EMAIL', 'SALES', 'Prise de contact : [Entreprise] x Parcel', 'Bonjour [Prénom],

Je vous contacte au sujet de l''expérience d''achat sur le site de [Entreprise].

Quand on cherche [Besoin], choisir entre [Produit A] et [Produit B] n''a rien d''évident sans conseil.

Face à ce genre d''hésitation, beaucoup renoncent : selon une étude Accenture, 74 % des consommateurs ont déjà abandonné un panier faute de savoir quel produit choisir.

Avec Parcel, un vendeur IA accompagne vos clients directement sur votre site :
• il leur pose les questions qu''un conseiller poserait sur leur situation ;
• il les oriente vers le produit adapté, en expliquant pourquoi ;
• il conseille comme en boutique, mais à toute heure.

Ce que vous y gagnez :
• des clients qui ne partent plus demander conseil à une IA, au risque d''acheter ailleurs, surtout avec l''arrivée de ChatGPT Ads ;
• +20 % de taux de conversion ;
• une intégration à votre site, sans refonte.

Je vous propose une démonstration de notre solution. Cela vous intéresserait-il ?

Bien à vous,', 'MAIL_1', ARRAY['T2']::TEXT[]),
('tier-t2-mail-2-bis', 'Relance 1 Bis · Tier 2', 'EMAIL', 'SALES', 'Re : Prise de contact : [Entreprise] x Parcel', 'Bonjour [Prénom],

Quand on cherche [Besoin], on repart rarement avec un seul produit. Encore faut-il savoir lesquels associer parmi les [Nombre de produits] références de votre catalogue.

Avec Parcel, un vendeur IA aide vos clients à composer leur panier, directement sur votre site :
• il part du projet du client, pas seulement de l''article recherché ;
• il lui propose les produits qui complètent son choix, en expliquant pourquoi ;
• il suit vos règles de mise en avant : nouveautés, produits phares, déstockage.

Ce que vous y gagnez :
• un panier moyen plus élevé ;
• des recommandations alignées sur vos priorités commerciales ;
• un tableau de bord qui vous montre ce que vos clients demandent avec leurs propres mots, et les questions restées sans produit adapté.

Pour que vous puissiez tester le vendeur IA Parcel sur votre site et vous faire votre propre avis, le premier mois vous est offert. Auriez-vous une disponibilité pour que je vous présente concrètement son fonctionnement ?

Bien à vous,', 'MAIL_2', ARRAY['T2']::TEXT[]),
('tier-t2-mail-3-bis', 'Relance 2 Bis · Tier 2', 'EMAIL', 'SALES', 'Re : Prise de contact : [Entreprise] x Parcel', 'Bonjour [Prénom],

Après l''achat aussi, vos clients ont des questions : « Quand vais-je recevoir ma commande ? », « Puis-je retourner un produit déjà ouvert ? », « Comment bien utiliser ce produit ? ».

Avec Parcel, un vendeur IA y répond jour et nuit, avant qu''elles n''arrivent à votre équipe, à partir de vos propres contenus : conditions de livraison, politique de retour, fiches produit, conseils d''utilisation.

Ce que vous y gagnez :
• un service client libéré des questions qui reviennent sans cesse ;
• des réponses immédiates, même le soir et le week-end.

Pour ne pas vous relancer inutilement, un simple chiffre en réponse me suffit :
1. Cela m''intéresse, parlons-en.
2. Je ne suis pas le bon interlocuteur, contactez plutôt : …
3. Revenez vers moi dans quelques mois (idéalement en : …).
4. Cela ne m''intéresse pas.

Bien à vous,', 'MAIL_3', ARRAY['T2']::TEXT[]),
('tier-t2-whatsapp-1-bis', 'WhatsApp Bis (premier contact) · Tier 2', 'WHATSAPP', 'SALES', '', 'Bonjour [Prénom],

Je vous écris à propos de l''expérience d''achat sur le site de [Entreprise].

Prenons un client qui arrive avec une question simple : « [Question client] ». En boutique, un vendeur y répond en deux questions. En ligne, il doit choisir seul parmi vos [Type de produits].

J''ai cofondé Parcel, un vendeur IA qui s''intègre à votre site sans refonte : il comprend la question du client, lui pose les bonnes questions et l''oriente vers le produit adapté. Résultat : +20 % de taux de conversion.

Une démonstration vous intéresserait-elle ?

[Signature]', 'WHATSAPP_1', ARRAY['T2']::TEXT[]),
('tier-t2-whatsapp-2-bis', 'WhatsApp 2 Bis (dernier message) · Tier 2', 'WHATSAPP', 'SALES', '', 'Bonjour [Prénom],

Pour que vous puissiez juger par vous-même, le premier mois du vendeur IA Parcel est offert. L''intégration se fait sans refonte du site.

C''est mon dernier message à ce sujet. Si l''essai vous tente, répondez simplement « oui » et je vous accompagne pour l''installation.

Bonne journée,
[Signature]', NULL, ARRAY['T2']::TEXT[]),
('tier-t3-linkedin-1-bis', 'LinkedIn 1 Bis (premier message) · Tier 3', 'LINKEDIN', 'SALES', '', 'Bonjour [Prénom],

Je vous contacte au sujet de l''expérience d''achat sur le site de [Entreprise].

Quand on cherche [Besoin], choisir entre [Produit A] et [Produit B] n''a rien d''évident sans conseil. Beaucoup renoncent à ce stade : 74 % des consommateurs ont déjà abandonné un panier faute de savoir quel produit choisir (étude Accenture).

Habitués à obtenir une réponse immédiate à leurs questions, les clients ne prennent plus le temps de lire les fiches produit. Ils demandent conseil à une IA, au risque d''acheter ailleurs, surtout avec l''arrivée de ChatGPT Ads.

Avec Parcel, vous offrez à vos clients les conseils d''un vendeur spécialisé, directement sur votre site. Mieux accompagnés, ils achètent davantage : +20 % de taux de conversion.

Auriez-vous 20 minutes pour une démonstration (application native Shopify) ?

[Mon prénom]', 'LINKEDIN_1', ARRAY['T3']::TEXT[]),
('tier-t3-linkedin-2-bis', 'Relance LinkedIn 1 Bis · Tier 3', 'LINKEDIN', 'SALES', '', 'Bonjour [Prénom],

Quand on cherche [Besoin], on repart rarement avec un seul produit. Encore faut-il savoir lesquels associer parmi les [Nombre de produits] références de votre catalogue.

Le vendeur IA Parcel ne s''arrête pas à l''article recherché : il part du projet du client et lui propose les produits qui y répondent, en expliquant pourquoi. Résultat : un panier moyen plus élevé.

Je vous propose de vous montrer, en 20 minutes, comment il guide vos clients dans leurs choix sur votre site. Pour que vous puissiez le tester et vous faire votre propre avis, le premier mois vous est offert.

[Mon prénom]', 'LINKEDIN_2', ARRAY['T3']::TEXT[]),
('tier-t3-mail-1-bis', 'Mail 1 Bis (premier contact) · Tier 3', 'EMAIL', 'SALES', 'Prise de contact : [Entreprise] x Parcel', 'Bonjour [Prénom],

Je vous contacte au sujet de l''expérience d''achat sur le site de [Entreprise].

Quand on cherche [Besoin], choisir entre [Produit A] et [Produit B] n''a rien d''évident sans conseil.

Face à ce genre d''hésitation, beaucoup renoncent : selon une étude Accenture, 74 % des consommateurs ont déjà abandonné un panier faute de savoir quel produit choisir.

Avec Parcel, un vendeur IA accompagne vos clients directement sur votre site :
• il leur pose les questions qu''un conseiller poserait sur leur situation ;
• il les oriente vers le produit adapté, en expliquant pourquoi ;
• il conseille comme en boutique, mais à toute heure.

Ce que vous y gagnez :
• des clients qui ne partent plus demander conseil à une IA, au risque d''acheter ailleurs, surtout avec l''arrivée de ChatGPT Ads ;
• +20 % de taux de conversion ;
• une application native Shopify, installée sans refonte du site.

Je vous propose une démonstration de notre solution. Cela vous intéresserait-il ?

Bien à vous,', 'MAIL_1', ARRAY['T3']::TEXT[]),
('tier-t3-mail-2-bis', 'Relance 1 Bis · Tier 3', 'EMAIL', 'SALES', 'Re : Prise de contact : [Entreprise] x Parcel', 'Bonjour [Prénom],

Quand on cherche [Besoin], on repart rarement avec un seul produit. Encore faut-il savoir lesquels associer parmi les [Nombre de produits] références de votre catalogue.

Avec Parcel, un vendeur IA aide vos clients à composer leur panier, directement sur votre site :
• il part du projet du client, pas seulement de l''article recherché ;
• il lui propose les produits qui complètent son choix, en expliquant pourquoi ;
• il suit vos règles de mise en avant : nouveautés, produits phares, déstockage.

Ce que vous y gagnez :
• un panier moyen plus élevé ;
• des recommandations alignées sur vos priorités commerciales ;
• un tableau de bord qui vous montre ce que vos clients demandent avec leurs propres mots, et les questions restées sans produit adapté.

Pour que vous puissiez tester le vendeur IA Parcel sur votre site et vous faire votre propre avis, le premier mois vous est offert. Auriez-vous une disponibilité pour que je vous présente concrètement son fonctionnement ?

Bien à vous,', 'MAIL_2', ARRAY['T3']::TEXT[]),
('tier-t3-mail-3-bis', 'Relance 2 Bis · Tier 3', 'EMAIL', 'SALES', 'Re : Prise de contact : [Entreprise] x Parcel', 'Bonjour [Prénom],

Après l''achat aussi, vos clients ont des questions : « Quand vais-je recevoir ma commande ? », « Puis-je retourner un produit déjà ouvert ? », « Comment bien utiliser ce produit ? ».

Avec Parcel, un vendeur IA y répond jour et nuit, avant qu''elles n''arrivent à votre équipe, à partir de vos propres contenus : conditions de livraison, politique de retour, fiches produit, conseils d''utilisation.

Ce que vous y gagnez :
• un service client libéré des questions qui reviennent sans cesse ;
• des réponses immédiates, même le soir et le week-end.

Pour ne pas vous relancer inutilement, un simple chiffre en réponse me suffit :
1. Cela m''intéresse, parlons-en.
2. Je ne suis pas le bon interlocuteur, contactez plutôt : …
3. Revenez vers moi dans quelques mois (idéalement en : …).
4. Cela ne m''intéresse pas.

Bien à vous,', 'MAIL_3', ARRAY['T3']::TEXT[]),
('tier-t3-whatsapp-1-bis', 'WhatsApp Bis (premier contact) · Tier 3', 'WHATSAPP', 'SALES', '', 'Bonjour [Prénom],

Je vous écris à propos de l''expérience d''achat sur le site de [Entreprise].

Prenons un client qui arrive avec une question simple : « [Question client] ». En boutique, un vendeur y répond en deux questions. En ligne, il doit choisir seul parmi vos [Type de produits].

J''ai cofondé Parcel, un vendeur IA qui s''installe nativement sur Shopify : il comprend la question du client, lui pose les bonnes questions et l''oriente vers le produit adapté. Résultat : +20 % de taux de conversion.

Une démonstration vous intéresserait-elle ?

[Signature]', 'WHATSAPP_1', ARRAY['T3']::TEXT[]),
('tier-t3-whatsapp-2-bis', 'WhatsApp 2 Bis (dernier message) · Tier 3', 'WHATSAPP', 'SALES', '', 'Bonjour [Prénom],

Pour que vous puissiez juger par vous-même, le premier mois du vendeur IA Parcel est offert. L''installation via Shopify prend quelques minutes, sans refonte du site.

C''est mon dernier message à ce sujet. Si l''essai vous tente, répondez simplement « oui » et je vous accompagne pour l''installation.

Bonne journée,
[Signature]', NULL, ARRAY['T3']::TEXT[])
ON CONFLICT ("id") DO NOTHING;
