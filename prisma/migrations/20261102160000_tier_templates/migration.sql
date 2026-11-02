-- Modèles de prospection écrits pour chaque Tier (mêmes étapes que le schéma de chaque Tier) : Mail 1 à Relance 3, LinkedIn et WhatsApp.
-- Ciblés sur leur Tier, ils passent avant les autres modèles pour une fiche de ce Tier ; les modèles existants restent pour les fiches sans Tier.
ALTER TABLE "EmailTemplate" ADD COLUMN IF NOT EXISTS "tiers" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

INSERT INTO "EmailTemplate" ("id", "name", "channel", "volet", "subject", "body", "stage", "tiers") VALUES
('tier-t1-mail-1', 'Mail 1 (premier contact) · Tier 1', 'EMAIL', 'SALES', 'Le Chat GPT de votre site [Site]', 'Bonjour [Prénom],

Sur un catalogue aussi large que celui de [Entreprise], vos clients ont souvent besoin d''un conseil avant d''acheter : quelle référence, quelle compatibilité, quel accessoire. Faute de réponse sur le site, ils vont la chercher sur ChatGPT ou chez un concurrent, et **l''achat se perd en route.**

C''est pour répondre à ce besoin qu''on a développé Parcel : **un vendeur IA branché sur votre catalogue** qui conseille les bons produits, compare les références, répond aux questions de vos clients et recommande les bons compléments, directement dans le parcours d''achat.

Des enseignes comme Decathlon ou Weldom l''utilisent déjà. Notre démarche est purement ROI : un premier pilote gratuit, puis un test sur une partie de votre trafic pour mesurer l''impact sur le **taux de conversion** et le **panier moyen** avant toute décision.

Auriez-vous 15 minutes dans les prochains jours pour en parler ?
Voici notre lien de prise de RDV : [Calendly](https://calendly.com/vianney-parcel-ia/30min)

Belle journée à vous !', 'MAIL_1', ARRAY['T1']::TEXT[]),
('tier-t1-mail-2', 'Relance 1 · Tier 1', 'EMAIL', 'SALES', 'Re : Le Chat GPT de votre site [Site]', 'Bonjour [Prénom],

Je me permets de revenir vers vous.

Sur un catalogue comme celui de [Entreprise], une recherche floue ou une question sans réponse se termine soit par un abandon, soit par un contact au service client. Parcel répond à ces questions directement sur le site, comme le ferait un vendeur en magasin.

Le déploiement se fait par étapes : un premier pilote gratuit, puis un test sur une partie du trafic pour mesurer le gain avant d''aller plus loin.

Avez-vous 15 minutes mardi ou jeudi prochain pour en discuter ?

Belle journée à vous !', 'MAIL_2', ARRAY['T1']::TEXT[]),
('tier-t1-mail-3', 'Relance 2 · Tier 1', 'EMAIL', 'SALES', 'Re : Le Chat GPT de votre site [Site]', 'Bonjour [Prénom],

Je me doute que votre agenda est bien rempli.

Plutôt qu''un appel, préférez-vous que je vous envoie une courte vidéo qui montre le vendeur IA en action sur un catalogue comparable à celui de [Entreprise] ? Vous pourrez la regarder à votre rythme et la partager facilement avec vos équipes e-commerce et techniques.

Dites-moi simplement si je vous envoie le lien !

Belle journée à vous !', 'MAIL_3', ARRAY['T1']::TEXT[]),
('tier-t1-mail-4', 'Relance 3 · Tier 1', 'EMAIL', 'SALES', 'Re : Le Chat GPT de votre site [Site]', 'Bonjour [Prénom],

Pour aller au plus direct : je peux vous préparer une démonstration de Parcel sur les catégories clés de [Entreprise], pour voir comment l''IA répond aux questions de vos visiteurs avec votre propre catalogue.

C''est souvent le plus parlant pour vos équipes : on voit tout de suite comment les freins à l''achat sont levés.

Est-ce que cela vous intéresse ? Si le sujet n''est pas d''actualité pour vous, dites-le-moi et je ne vous relancerai plus.

Belle journée à vous !', 'MAIL_4', ARRAY['T1']::TEXT[]),
('tier-t1-linkedin-1', 'LinkedIn 1 (premier message) · Tier 1', 'LINKEDIN', 'SALES', '', 'Bonjour [Prénom],

Sur un catalogue comme celui de [Entreprise], beaucoup de clients ont besoin d''un conseil avant d''acheter, et ne le trouvent pas en ligne.

On a développé Parcel, un conseiller de vente IA qui guide les acheteurs, compare les références et recommande les bons accessoires, intégré à votre site. Des enseignes comme Decathlon ou Weldom l''utilisent déjà pour améliorer leur conversion.

Votre regard sur le sujet m''intéresserait : auriez-vous 15 minutes la semaine prochaine pour en parler ?

[Mon prénom]', 'LINKEDIN_1', ARRAY['T1']::TEXT[]),
('tier-t1-linkedin-2', 'Relance LinkedIn 1 · Tier 1', 'LINKEDIN', 'SALES', '', 'Bonjour [Prénom],

Je me permets de remonter mon message.

L''enjeu pour une enseigne comme [Entreprise] : accompagner chaque client en ligne avec l''expertise de vos vendeurs, avec un ROI mesuré sur le taux de conversion et le panier moyen. On avance par étapes, avec un premier pilote gratuit.

Auriez-vous 15 minutes pour en discuter ?

Belle semaine,
[Mon prénom]', 'LINKEDIN_2', ARRAY['T1']::TEXT[]),
('tier-t1-linkedin-3', 'Relance LinkedIn 2 · Tier 1', 'LINKEDIN', 'SALES', '', 'Bonjour [Prénom],

Plutôt qu''un appel difficile à caler, je peux vous partager une courte vidéo qui montre le conseiller IA en action sur un catalogue comparable à celui de [Entreprise]. Pratique aussi pour la faire circuler en interne.

Je vous envoie le lien ?

[Mon prénom]', 'LINKEDIN_3', ARRAY['T1']::TEXT[]),
('tier-t1-whatsapp-1', 'WhatsApp (premier contact) · Tier 1', 'WHATSAPP', 'SALES', '', 'Bonjour [Prénom], [Mon prénom] de Parcel.

On a développé un conseiller de vente IA pour les sites e-commerce : il guide vos clients vers les bons produits et répond à leurs questions directement sur [Site]. Des enseignes comme Decathlon et Weldom l''utilisent déjà.

Auriez-vous 10 minutes cette semaine pour en parler ?', 'WHATSAPP_1', ARRAY['T1']::TEXT[]),
('tier-t2-mail-1', 'Mail 1 (premier contact) · Tier 2', 'EMAIL', 'SALES', 'Le Chat GPT de votre site [Site]', 'Bonjour [Prénom],

Le catalogue de [Entreprise] demande un vrai rôle de conseil pour orienter les visiteurs vers la bonne référence. Dès qu''un client hésite sur la taille, l''usage ou la compatibilité d''un produit, faute de conseiller, il quitte le site pour demander à ChatGPT, et **le plus souvent, il n''achète pas.**

C''est pour répondre à ce besoin qu''on a développé Parcel : **un vendeur IA connecté à votre boutique** qui conseille les bons produits, répond aux questions de compatibilité, compare les références et recommande les bons compléments, directement dans le parcours d''achat.

Des spécialistes comme Tonton Outdoor l''utilisent déjà. On est purement ROI : on teste gratuitement pendant 2 semaines sur votre boutique, on mesure l''impact sur le **taux de conversion** et le **panier moyen**, et vous décidez ensuite.

Auriez-vous 10 minutes cette semaine pour un rapide échange ?
Voici notre lien de prise de RDV : [Calendly](https://calendly.com/vianney-parcel-ia/30min)

Belle journée à vous !', 'MAIL_1', ARRAY['T2']::TEXT[]),
('tier-t2-mail-2', 'Relance 1 · Tier 2', 'EMAIL', 'SALES', 'Re : Le Chat GPT de votre site [Site]', 'Bonjour [Prénom],

Je me permets une relance rapide.

Quand un visiteur hésite sur la taille, la compatibilité ou le bon accessoire, il quitte souvent le site pour chercher la réponse ailleurs. Parcel joue le rôle du conseiller expert que vous auriez en boutique : il lève le doute en direct et suggère les articles complémentaires.

Le test de 2 semaines est gratuit et se juge sur vos propres chiffres.

Seriez-vous disponible 10 minutes mardi ou jeudi prochain ?

Belle journée à vous !', 'MAIL_2', ARRAY['T2']::TEXT[]),
('tier-t2-mail-3', 'Relance 2 · Tier 2', 'EMAIL', 'SALES', 'Re : Le Chat GPT de votre site [Site]', 'Bonjour [Prénom],

Je me doute que votre agenda est bien rempli.

Plutôt qu''un appel à caler, préférez-vous que je vous envoie une courte vidéo qui montre le vendeur IA en action sur un catalogue technique comparable à celui de [Entreprise] ?

Vous verrez concrètement l''expérience client, à votre rythme. Dites-moi si vous souhaitez que je vous partage le lien !

Belle journée à vous !', 'MAIL_3', ARRAY['T2']::TEXT[]),
('tier-t2-mail-4', 'Relance 3 · Tier 2', 'EMAIL', 'SALES', 'Re : Le Chat GPT de votre site [Site]', 'Bonjour [Prénom],

Pour aller au plus direct : je peux vous préparer une démonstration de Parcel sur les catégories clés de [Entreprise], pour voir comment l''IA répond aux doutes de vos visiteurs sur vos propres produits.

Le résultat est assez parlant sur la levée des freins à l''achat.

Est-ce que cela vous intéresse ? Si ce n''est pas le bon moment, dites-le-moi simplement et je ne vous relancerai plus.

Belle journée à vous !', 'MAIL_4', ARRAY['T2']::TEXT[]),
('tier-t2-linkedin-1', 'LinkedIn 1 (premier message) · Tier 2', 'LINKEDIN', 'SALES', '', 'Bonjour [Prénom],

Chez un spécialiste comme [Entreprise], le conseil fait la différence : taille, usage, compatibilité. En ligne, c''est souvent là que l''acheteur décroche.

On a développé Parcel, un conseiller de vente IA qui guide les acheteurs, répond aux questions de compatibilité et recommande les bons accessoires. Des spécialistes comme Tonton Outdoor l''utilisent déjà.

Auriez-vous 10 minutes la semaine prochaine pour en parler ?

[Mon prénom]', 'LINKEDIN_1', ARRAY['T2']::TEXT[]),
('tier-t2-linkedin-2', 'Relance LinkedIn 1 · Tier 2', 'LINKEDIN', 'SALES', '', 'Bonjour [Prénom],

Je me permets de remonter mon message.

Nos clients spécialistes cherchent surtout à lever les doutes avant l''ajout au panier (compatibilité, taille, usage) et à proposer le bon accessoire au bon moment. On le teste gratuitement 2 semaines sur votre boutique, chiffres à l''appui.

Un échange de 10 minutes cette semaine ou la suivante ?

[Mon prénom]', 'LINKEDIN_2', ARRAY['T2']::TEXT[]),
('tier-t2-linkedin-3', 'Relance LinkedIn 2 · Tier 2', 'LINKEDIN', 'SALES', '', 'Bonjour [Prénom],

Plutôt qu''un appel souvent difficile à caler, préférez-vous que je vous partage une courte vidéo qui montre le conseiller IA en action sur une boutique comparable à [Entreprise] ?

Dites-moi si je vous envoie le lien !

[Mon prénom]', 'LINKEDIN_3', ARRAY['T2']::TEXT[]),
('tier-t2-whatsapp-1', 'WhatsApp (premier contact) · Tier 2', 'WHATSAPP', 'SALES', '', 'Bonjour [Prénom], [Mon prénom] de Parcel.

On a développé le « ChatGPT » de votre site : un conseiller IA, directement sur [Site], qui guide vos clients vers le bon produit, répond à leurs questions de taille ou de compatibilité et propose les bons accessoires. Des spécialistes comme Tonton Outdoor l''utilisent déjà.

Auriez-vous 10 minutes cette semaine pour en parler ?', 'WHATSAPP_1', ARRAY['T2']::TEXT[]),
('tier-t3-mail-1', 'Mail 1 (premier contact) · Tier 3', 'EMAIL', 'SALES', 'Le Chat GPT de votre site [Site]', 'Bonjour [Prénom],

En parcourant [Entreprise], j''ai remarqué que vos produits demandent souvent un conseil avant l''achat. Quand un visiteur hésite et que personne n''est là pour lui répondre, il quitte le site, et la vente avec.

C''est pour ça qu''on a développé Parcel : **un vendeur IA qui s''installe sur votre boutique**, répond aux questions de vos clients, les oriente vers le bon produit et propose les bons compléments, même quand vous n''êtes pas disponible.

Vous pouvez l''essayer gratuitement pendant 2 semaines et juger sur vos propres ventes.

Auriez-vous 10 minutes cette semaine pour que je vous le montre ?
Voici notre lien de prise de RDV : [Calendly](https://calendly.com/vianney-parcel-ia/30min)

Belle journée à vous !', 'MAIL_1', ARRAY['T3']::TEXT[]),
('tier-t3-mail-2', 'Relance 1 · Tier 3', 'EMAIL', 'SALES', 'Re : Le Chat GPT de votre site [Site]', 'Bonjour [Prénom],

Petite relance : quand on gère sa boutique, difficile de répondre à chaque client qui hésite. Parcel le fait à votre place, directement sur le site, à partir de vos fiches produits.

L''essai de 2 semaines est gratuit. Un créneau de 10 minutes mardi ou jeudi vous irait ?

Belle journée à vous !', 'MAIL_2', ARRAY['T3']::TEXT[]),
('tier-t3-mail-3', 'Relance 2 · Tier 3', 'EMAIL', 'SALES', 'Re : Le Chat GPT de votre site [Site]', 'Bonjour [Prénom],

Je ne veux pas vous encombrer : préférez-vous que je vous envoie une courte vidéo qui montre Parcel en action sur une boutique comme la vôtre ? Vous jugerez par vous-même, à votre rythme, si ça vaut le coup pour [Entreprise].

Si ce n''est pas le bon moment, dites-le-moi simplement et je ne vous relancerai plus.

Belle journée à vous !', 'MAIL_3', ARRAY['T3']::TEXT[]),
('tier-t3-linkedin-1', 'LinkedIn 1 (premier message) · Tier 3', 'LINKEDIN', 'SALES', '', 'Bonjour [Prénom],

J''ai découvert [Entreprise] : vos produits demandent souvent un conseil avant l''achat, et quand on gère sa boutique, impossible de répondre à chaque visiteur qui hésite.

Parcel est un vendeur IA qui s''en charge directement sur votre site. Vous pouvez l''essayer gratuitement pendant 2 semaines.

Je vous le montre en 10 minutes ?

[Mon prénom]', 'LINKEDIN_1', ARRAY['T3']::TEXT[]),
('tier-t3-linkedin-2', 'Relance LinkedIn 1 · Tier 3', 'LINKEDIN', 'SALES', '', 'Bonjour [Prénom],

Je me permets de remonter mon message. Si c''est plus simple, je peux vous envoyer une courte vidéo de Parcel en action sur une boutique comme la vôtre.

Je vous l''envoie ?

[Mon prénom]', 'LINKEDIN_2', ARRAY['T3']::TEXT[]),
('tier-t3-whatsapp-1', 'WhatsApp (premier contact) · Tier 3', 'WHATSAPP', 'SALES', '', 'Bonjour [Prénom], [Mon prénom] de Parcel.

J''ai vu votre boutique [Entreprise] : on a créé un vendeur IA qui conseille vos clients directement sur votre site, même quand vous n''êtes pas disponible. L''essai est gratuit pendant 2 semaines.

Je vous le montre en 10 minutes cette semaine ?', 'WHATSAPP_1', ARRAY['T3']::TEXT[])
ON CONFLICT ("id") DO NOTHING;
