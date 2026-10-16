-- Playbook commercial (48 mails) dans Gestion › Modèles, volet Sales, chacun ciblé sur une fonction et/ou un CMS :
-- le cockpit et la fiche proposent d'office, à chaque étape, le mail écrit pour la fonction du contact et le CMS de la boutique.
-- Idempotent : colonnes ajoutées si absentes ; un modèle n'est ajouté que si aucun modèle du même nom n'existe pour ce canal
-- (un modèle supprimé ensuite ne revient pas).

ALTER TABLE "EmailTemplate" ADD COLUMN IF NOT EXISTS "roles" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "EmailTemplate" ADD COLUMN IF NOT EXISTS "cms" "CompanyCms"[] NOT NULL DEFAULT ARRAY[]::"CompanyCms"[];

INSERT INTO "EmailTemplate" ("id", "name", "channel", "volet", "subject", "body", "roles", "cms", "createdAt")
SELECT $t$seed-playbook-01$t$, $t$Mail 1 · Premier contact · CEO / fondateur$t$, 'EMAIL'::"TemplateChannel", 'SALES'::"Volet", $t$[Entreprise] : et si votre site conseillait aussi bien que vos vendeurs ?$t$, $t$Bonjour [Prénom],

Chez [Entreprise], votre différence se joue aussi dans le conseil autour de [UNIVERS]. En ligne, même un client motivé peut se perdre entre les références.

Avec Parcel, notre vendeur IA, il peut simplement dire « [Question client] ». L'IA pose les bonnes questions, compare les produits de votre catalogue et l'aide à faire un vrai choix, accessoires compris.

Je pense que ça vaut le coup de vous montrer ce qu'on a construit, directement sur un exemple de votre métier.

Voici mon agenda pour une démo de 15 minutes : [Lien Calendly]

Bonne journée,
[Signature]$t$, ARRAY[$t$DIRIGEANT$t$]::TEXT[], ARRAY[]::"CompanyCms"[], TIMESTAMP '2026-10-17 12:00:00' - INTERVAL '1 seconds'
WHERE NOT EXISTS (SELECT 1 FROM "EmailTemplate" WHERE "id" = $t$seed-playbook-01$t$ OR ("name" = $t$Mail 1 · Premier contact · CEO / fondateur$t$ AND "channel" = 'EMAIL' AND "volet" = 'SALES'));

INSERT INTO "EmailTemplate" ("id", "name", "channel", "volet", "subject", "body", "roles", "cms", "createdAt")
SELECT $t$seed-playbook-02$t$, $t$Mail 1 · Premier contact · Direction e-commerce$t$, 'EMAIL'::"TemplateChannel", 'SALES'::"Volet", $t$Et si l'IA aidait vos clients à choisir sur [CATÉGORIE] ?$t$, $t$Bonjour [Prénom],

Sur [Entreprise], le client qui hésite entre [PRODUITS / GAMMES] a besoin de conseils, pas seulement de filtres supplémentaires.

C'est exactement le rôle de Parcel : notre IA comprend ce qu'il cherche, lui pose quelques questions et lui recommande les bonnes références, en expliquant les différences et les compléments utiles.

L'objectif chez vous serait concret : tester si ce conseil fait progresser la conversion et le panier moyen sur [CATÉGORIE].

Je peux vous montrer le parcours en 15 minutes : [Lien Calendly]

Bien à vous,
[Signature]$t$, ARRAY[$t$ECOMMERCE$t$]::TEXT[], ARRAY[]::"CompanyCms"[], TIMESTAMP '2026-10-17 12:00:00' - INTERVAL '2 seconds'
WHERE NOT EXISTS (SELECT 1 FROM "EmailTemplate" WHERE "id" = $t$seed-playbook-02$t$ OR ("name" = $t$Mail 1 · Premier contact · Direction e-commerce$t$ AND "channel" = 'EMAIL' AND "volet" = 'SALES'));

INSERT INTO "EmailTemplate" ("id", "name", "channel", "volet", "subject", "body", "roles", "cms", "createdAt")
SELECT $t$seed-playbook-03$t$, $t$Mail 1 · Premier contact · CDO / transformation$t$, 'EMAIL'::"TemplateChannel", 'SALES'::"Volet", $t$Faire entrer l'IA dans le parcours d'achat de [Entreprise]$t$, $t$Bonjour [Prénom],

Les consommateurs prennent l'habitude de décrire leurs besoins à une IA. Pourtant, une fois sur un site marchand, ils doivent encore passer par les filtres, les fiches et les comparaisons manuelles.

Nous avons créé Parcel pour combler cet écart : une expérience d'achat IA intégrée au site, qui comprend l'intention, conseille à partir du catalogue et reste pilotée par les règles du marchand.

Sur [Entreprise], j'aimerais surtout vous montrer ce que cela change sur [CAS D'USAGE], plutôt que vous envoyer un discours de plus sur l'IA.

Auriez-vous 20 minutes ? [Lien Calendly]

Bien cordialement,
[Signature]$t$, ARRAY[$t$DIGITAL$t$]::TEXT[], ARRAY[]::"CompanyCms"[], TIMESTAMP '2026-10-17 12:00:00' - INTERVAL '3 seconds'
WHERE NOT EXISTS (SELECT 1 FROM "EmailTemplate" WHERE "id" = $t$seed-playbook-03$t$ OR ("name" = $t$Mail 1 · Premier contact · CDO / transformation$t$ AND "channel" = 'EMAIL' AND "volet" = 'SALES'));

INSERT INTO "EmailTemplate" ("id", "name", "channel", "volet", "subject", "body", "roles", "cms", "createdAt")
SELECT $t$seed-playbook-04$t$, $t$Mail 1 · Premier contact · DSI / CTO$t$, 'EMAIL'::"TemplateChannel", 'SALES'::"Volet", $t$Parcel : IA produit et intégration à [CMS]$t$, $t$Bonjour [Prénom],

Je vous contacte au sujet de Parcel, notre moteur IA de recherche et de conseil produit. Le visiteur décrit son besoin ; Parcel s'appuie sur les données du catalogue et les règles métier pour lui proposer une sélection expliquée.

Sur [CMS], la vraie question est évidemment l'intégration : flux produits, variantes, prix/stocks, contexte de navigation et mesure des interactions. Nous ne proposons pas de refaire votre site.

Je serais heureux de vous montrer le fonctionnement et de discuter franchement des contraintes techniques avant d'envisager un pilote.

Voici mon agenda : [Lien Calendly]

Bien à vous,
[Signature]$t$, ARRAY[$t$TECH$t$]::TEXT[], ARRAY[]::"CompanyCms"[], TIMESTAMP '2026-10-17 12:00:00' - INTERVAL '4 seconds'
WHERE NOT EXISTS (SELECT 1 FROM "EmailTemplate" WHERE "id" = $t$seed-playbook-04$t$ OR ("name" = $t$Mail 1 · Premier contact · DSI / CTO$t$ AND "channel" = 'EMAIL' AND "volet" = 'SALES'));

INSERT INTO "EmailTemplate" ("id", "name", "channel", "volet", "subject", "body", "roles", "cms", "createdAt")
SELECT $t$seed-playbook-05$t$, $t$Mail 1 · Premier contact · Acquisition / growth$t$, 'EMAIL'::"TemplateChannel", 'SALES'::"Volet", $t$Et si l'IA convertissait mieux le trafic déjà acquis ?$t$, $t$Bonjour [Prénom],

Vous investissez pour attirer des visiteurs sur [Entreprise]. Mais lorsqu'ils cherchent [EXEMPLE DE BESOIN], les filtres ne suffisent pas toujours à les aider à acheter.

Parcel est un vendeur IA qui accompagne ces visiteurs : il précise le besoin, compare les produits et recommande ce qui leur correspond vraiment, avec les accessoires pertinents.

Pour une équipe acquisition, la question est simple : est-ce que cela améliore la conversion du trafic existant ? Nous proposons de le mesurer, pas de vous demander de le croire sur parole.

Je peux vous montrer un exemple en 15 minutes : [Lien Calendly]

Bonne journée,
[Signature]$t$, ARRAY[$t$MARKETING$t$]::TEXT[], ARRAY[]::"CompanyCms"[], TIMESTAMP '2026-10-17 12:00:00' - INTERVAL '5 seconds'
WHERE NOT EXISTS (SELECT 1 FROM "EmailTemplate" WHERE "id" = $t$seed-playbook-05$t$ OR ("name" = $t$Mail 1 · Premier contact · Acquisition / growth$t$ AND "channel" = 'EMAIL' AND "volet" = 'SALES'));

INSERT INTO "EmailTemplate" ("id", "name", "channel", "volet", "subject", "body", "roles", "cms", "createdAt")
SELECT $t$seed-playbook-06$t$, $t$Mail 1 · Premier contact · Merchandising$t$, 'EMAIL'::"TemplateChannel", 'SALES'::"Volet", $t$Mettre votre expertise produit au service de l'IA$t$, $t$Bonjour [Prénom],

Entre [PRODUIT A] et [PRODUIT B], un bon vendeur sait expliquer le vrai compromis. Sur une fiche produit, c'est plus compliqué.

Nous avons développé Parcel pour transmettre ce niveau de conseil en ligne grâce à l'IA : l'outil comprend l'usage du client, compare les critères qui comptent et propose aussi les accessoires compatibles.

Je serais curieux de le confronter à un cas difficile de votre catalogue [CATÉGORIE]. Ce sont justement les scénarios les plus intéressants en démo.

Un créneau ici si vous êtes partant : [Lien Calendly]

Bien à vous,
[Signature]$t$, ARRAY[$t$MERCHANDISING$t$]::TEXT[], ARRAY[]::"CompanyCms"[], TIMESTAMP '2026-10-17 12:00:00' - INTERVAL '6 seconds'
WHERE NOT EXISTS (SELECT 1 FROM "EmailTemplate" WHERE "id" = $t$seed-playbook-06$t$ OR ("name" = $t$Mail 1 · Premier contact · Merchandising$t$ AND "channel" = 'EMAIL' AND "volet" = 'SALES'));

INSERT INTO "EmailTemplate" ("id", "name", "channel", "volet", "subject", "body", "roles", "cms", "createdAt")
SELECT $t$seed-playbook-07$t$, $t$Mail 1 · Premier contact · Expérience client / SAV$t$, 'EMAIL'::"TemplateChannel", 'SALES'::"Volet", $t$Une IA qui conseille avant que le client n'abandonne son achat$t$, $t$Bonjour [Prénom],

« Est-ce compatible ? », « quelle taille prendre ? », « qu'est-ce qui change entre ces deux modèles ? » : ces questions se posent souvent avant l'achat, quand personne n'est là pour répondre.

Parcel est notre vendeur IA intégré au parcours e-commerce. Il aide le client à choisir à partir de votre catalogue et, selon les fonctionnalités activées, peut assurer le relais vers l'assistance humaine.

Je pense que [CAS D'USAGE CX] pourrait être un bon point de départ chez [Entreprise].

Je peux vous montrer le résultat en 15 minutes : [Lien Calendly]

Bonne journée,
[Signature]$t$, ARRAY[$t$SERVICE_CLIENT$t$]::TEXT[], ARRAY[]::"CompanyCms"[], TIMESTAMP '2026-10-17 12:00:00' - INTERVAL '7 seconds'
WHERE NOT EXISTS (SELECT 1 FROM "EmailTemplate" WHERE "id" = $t$seed-playbook-07$t$ OR ("name" = $t$Mail 1 · Premier contact · Expérience client / SAV$t$ AND "channel" = 'EMAIL' AND "volet" = 'SALES'));

INSERT INTO "EmailTemplate" ("id", "name", "channel", "volet", "subject", "body", "roles", "cms", "createdAt")
SELECT $t$seed-playbook-08$t$, $t$Mail 1 · Premier contact · CEO grand compte (ultra court)$t$, 'EMAIL'::"TemplateChannel", 'SALES'::"Volet", $t$[Entreprise] : le conseil magasin, désormais avec l'IA$t$, $t$Bonjour [Prénom],

J'ai cofondé Parcel, une IA qui permet à un site e-commerce de conseiller ses clients comme un excellent vendeur : elle comprend leur besoin, compare le catalogue et les guide jusqu'au bon achat.

Sur [Entreprise], je pense notamment à [CAS CLIENT TRÈS PRÉCIS]. La démo sur ce type de demande est plus parlante qu'un deck.

Je peux vous la montrer en 15 minutes : [Lien Calendly]

Bien à vous,
[Signature]$t$, ARRAY[$t$DIRIGEANT$t$]::TEXT[], ARRAY[]::"CompanyCms"[], TIMESTAMP '2026-10-17 12:00:00' - INTERVAL '8 seconds'
WHERE NOT EXISTS (SELECT 1 FROM "EmailTemplate" WHERE "id" = $t$seed-playbook-08$t$ OR ("name" = $t$Mail 1 · Premier contact · CEO grand compte (ultra court)$t$ AND "channel" = 'EMAIL' AND "volet" = 'SALES'));

INSERT INTO "EmailTemplate" ("id", "name", "channel", "volet", "subject", "body", "roles", "cms", "createdAt")
SELECT $t$seed-playbook-09$t$, $t$Mail 1 · Premier contact · Petit marchand Shopify$t$, 'EMAIL'::"TemplateChannel", 'SALES'::"Volet", $t$Un vrai vendeur IA sur votre boutique Shopify$t$, $t$Bonjour [Prénom],

J'ai regardé [Entreprise] : sur [CATÉGORIE], vos clients gagneraient probablement à pouvoir demander conseil plutôt que de parcourir les fiches une par une.

C'est ce que fait Parcel. Notre IA pose les bonnes questions, compare vos produits et aide le visiteur à trouver celui qui lui convient, comme en magasin.

L'application est sur Shopify et peut se tester sur un thème brouillon, sans toucher au site publié : https://apps.shopify.com/parcel?locale=fr

Si vous voulez d'abord voir ce que ça donne : [Lien Calendly]

Bonne journée,
[Signature]$t$, ARRAY[]::TEXT[], ARRAY[$t$SHOPIFY$t$]::"CompanyCms"[], TIMESTAMP '2026-10-17 12:00:00' - INTERVAL '9 seconds'
WHERE NOT EXISTS (SELECT 1 FROM "EmailTemplate" WHERE "id" = $t$seed-playbook-09$t$ OR ("name" = $t$Mail 1 · Premier contact · Petit marchand Shopify$t$ AND "channel" = 'EMAIL' AND "volet" = 'SALES'));

INSERT INTO "EmailTemplate" ("id", "name", "channel", "volet", "subject", "body", "roles", "cms", "createdAt")
SELECT $t$seed-playbook-10$t$, $t$Mail 1 · Premier contact · Mid-market Shopify$t$, 'EMAIL'::"TemplateChannel", 'SALES'::"Volet", $t$[Entreprise] : une expérience d'achat IA à tester sur Shopify$t$, $t$Bonjour [Prénom],

Aujourd'hui, quelqu'un peut demander à ChatGPT quel [PRODUIT] acheter… puis revenir sur votre site pour rechercher tout seul la bonne référence.

Nous avons créé Parcel pour que cette expérience existe directement chez [Entreprise]. L'IA comprend le besoin, compare votre catalogue et accompagne le client jusqu'au produit et aux bons compléments.

Comme vous êtes sur Shopify, on peut commencer par un test sur thème brouillon : https://apps.shopify.com/parcel?locale=fr

Je vous montre deux scénarios concrets en 15 minutes ? [Lien Calendly]

À bientôt,
[Signature]$t$, ARRAY[$t$ECOMMERCE$t$, $t$DIRIGEANT$t$]::TEXT[], ARRAY[$t$SHOPIFY$t$]::"CompanyCms"[], TIMESTAMP '2026-10-17 12:00:00' - INTERVAL '10 seconds'
WHERE NOT EXISTS (SELECT 1 FROM "EmailTemplate" WHERE "id" = $t$seed-playbook-10$t$ OR ("name" = $t$Mail 1 · Premier contact · Mid-market Shopify$t$ AND "channel" = 'EMAIL' AND "volet" = 'SALES'));

INSERT INTO "EmailTemplate" ("id", "name", "channel", "volet", "subject", "body", "roles", "cms", "createdAt")
SELECT $t$seed-playbook-11$t$, $t$Mail 1 · Premier contact · Grand compte Shopify$t$, 'EMAIL'::"TemplateChannel", 'SALES'::"Volet", $t$Déployer un vendeur IA sur [Entreprise], sans toucher au site en direct$t$, $t$Bonjour [Prénom],

Avec la profondeur de catalogue de [Entreprise], choisir [CAS D'USAGE] demande souvent autant de conseil que de recherche.

Parcel apporte ce conseil grâce à l'IA, directement dans le parcours d'achat : qualification du besoin, comparaison argumentée, recommandations issues de vos références et de vos règles métier.

Votre environnement Shopify permet de montrer le produit sur un thème brouillon, avant toute exposition aux visiteurs. Si l'équipe est convaincue, l'impact business peut ensuite être testé sur un trafic limité.

Je peux vous faire une démo sur [CATÉGORIE] : [Lien Calendly]

Bien cordialement,
[Signature]$t$, ARRAY[$t$DIGITAL$t$, $t$ECOMMERCE$t$]::TEXT[], ARRAY[$t$SHOPIFY$t$]::"CompanyCms"[], TIMESTAMP '2026-10-17 12:00:00' - INTERVAL '11 seconds'
WHERE NOT EXISTS (SELECT 1 FROM "EmailTemplate" WHERE "id" = $t$seed-playbook-11$t$ OR ("name" = $t$Mail 1 · Premier contact · Grand compte Shopify$t$ AND "channel" = 'EMAIL' AND "volet" = 'SALES'));

INSERT INTO "EmailTemplate" ("id", "name", "channel", "volet", "subject", "body", "roles", "cms", "createdAt")
SELECT $t$seed-playbook-12$t$, $t$Mail 1 · Premier contact · Magento / Adobe Commerce$t$, 'EMAIL'::"TemplateChannel", 'SALES'::"Volet", $t$L'IA comme vendeur expert sur votre Magento$t$, $t$Bonjour [Prénom],

J'ai remarqué que le choix de [CATÉGORIE] sur [Entreprise] demande une vraie expertise. Même avec de bons filtres, le client ne sait pas forcément quel modèle lui correspond.

Parcel est une IA d'achat qui lui permet d'expliquer son besoin, d'affiner sa recherche et de comparer vos références comme avec un vendeur spécialisé.

Nous pouvons d'abord faire la démonstration sur un export de votre catalogue, sans modifier Magento. La question de l'intégration vient ensuite, si le résultat vous intéresse.

Un aperçu en 20 minutes ? [Lien Calendly]

Bonne journée,
[Signature]$t$, ARRAY[$t$ECOMMERCE$t$]::TEXT[], ARRAY[$t$MAGENTO$t$]::"CompanyCms"[], TIMESTAMP '2026-10-17 12:00:00' - INTERVAL '12 seconds'
WHERE NOT EXISTS (SELECT 1 FROM "EmailTemplate" WHERE "id" = $t$seed-playbook-12$t$ OR ("name" = $t$Mail 1 · Premier contact · Magento / Adobe Commerce$t$ AND "channel" = 'EMAIL' AND "volet" = 'SALES'));

INSERT INTO "EmailTemplate" ("id", "name", "channel", "volet", "subject", "body", "roles", "cms", "createdAt")
SELECT $t$seed-playbook-13$t$, $t$Mail 1 · Premier contact · PrestaShop / WooCommerce$t$, 'EMAIL'::"TemplateChannel", 'SALES'::"Volet", $t$Vos clients peuvent enfin expliquer ce qu'ils cherchent à une IA$t$, $t$Bonjour [Prénom],

Un visiteur ne connaît pas toujours la référence qu'il lui faut. Il sait surtout ce qu'il veut faire : « [Question client] ».

Avec Parcel, notre IA transforme cette demande en conseils concrets : elle questionne, compare les produits de [Entreprise] et aide à constituer un choix cohérent.

Nous pouvons vous montrer le fonctionnement sur [CATÉGORIE], puis regarder avec votre équipe ce qu'impliquerait l'intégration à [CMS].

Voici mon agenda : [Lien Calendly]

Bien à vous,
[Signature]$t$, ARRAY[$t$ECOMMERCE$t$]::TEXT[], ARRAY[$t$PRESTASHOP$t$, $t$WOOCOMMERCE$t$]::"CompanyCms"[], TIMESTAMP '2026-10-17 12:00:00' - INTERVAL '13 seconds'
WHERE NOT EXISTS (SELECT 1 FROM "EmailTemplate" WHERE "id" = $t$seed-playbook-13$t$ OR ("name" = $t$Mail 1 · Premier contact · PrestaShop / WooCommerce$t$ AND "channel" = 'EMAIL' AND "volet" = 'SALES'));

INSERT INTO "EmailTemplate" ("id", "name", "channel", "volet", "subject", "body", "roles", "cms", "createdAt")
SELECT $t$seed-playbook-14$t$, $t$Situation · Déjà équipé d'un chatbot$t$, 'EMAIL'::"TemplateChannel", 'SALES'::"Volet", $t$Au-delà du chatbot : l'IA qui fait choisir les bons produits$t$, $t$Bonjour [Prénom],

J'ai vu que vous utilisez déjà [Concurrent]. Je ne vais pas vous expliquer qu'il vous faut « de l'IA » de plus sur le site.

Parcel travaille surtout en amont du SAV : c'est un vendeur IA qui aide à chercher, comparer et choisir dans votre catalogue. Sur « [Question client] », il peut aller jusqu'à expliquer les compromis et proposer les bons compléments.

Le plus parlant serait de comparer ce cas avec ce que fait votre outil actuel.

Je vous le montre en 15 minutes ? [Lien Calendly]

Bonne journée,
[Signature]$t$, ARRAY[]::TEXT[], ARRAY[]::"CompanyCms"[], TIMESTAMP '2026-10-17 12:00:00' - INTERVAL '14 seconds'
WHERE NOT EXISTS (SELECT 1 FROM "EmailTemplate" WHERE "id" = $t$seed-playbook-14$t$ OR ("name" = $t$Situation · Déjà équipé d'un chatbot$t$ AND "channel" = 'EMAIL' AND "volet" = 'SALES'));

INSERT INTO "EmailTemplate" ("id", "name", "channel", "volet", "subject", "body", "roles", "cms", "createdAt")
SELECT $t$seed-playbook-15$t$, $t$Situation · Introduction par un tiers$t$, 'EMAIL'::"TemplateChannel", 'SALES'::"Volet", $t$[INTRODUCTEUR] m'a conseillé de vous montrer Parcel$t$, $t$Bonjour [Prénom],

J'ai échangé avec [INTRODUCTEUR], qui m'a suggéré de vous écrire au sujet de [ENJEU OU UNIVERS].

Avec mon associé, nous avons développé Parcel, un vendeur IA pour l'e-commerce : au lieu de chercher seul, le client explique ce dont il a besoin et l'IA l'aide à comparer vos produits et à faire le bon choix.

J'aimerais beaucoup vous montrer ce que ça donnerait chez [Entreprise], notamment pour [CAS D'USAGE].

Si vous êtes disponible, voici mon agenda : [Lien Calendly]

Bonne journée,
[Signature]$t$, ARRAY[]::TEXT[], ARRAY[]::"CompanyCms"[], TIMESTAMP '2026-10-17 12:00:00' - INTERVAL '15 seconds'
WHERE NOT EXISTS (SELECT 1 FROM "EmailTemplate" WHERE "id" = $t$seed-playbook-15$t$ OR ("name" = $t$Situation · Introduction par un tiers$t$ AND "channel" = 'EMAIL' AND "volet" = 'SALES'));

INSERT INTO "EmailTemplate" ("id", "name", "channel", "volet", "subject", "body", "roles", "cms", "createdAt")
SELECT $t$seed-playbook-16$t$, $t$Après appel · Shopify confirmé$t$, 'EMAIL'::"TemplateChannel", 'SALES'::"Volet", $t$Suite à notre appel — Parcel sur votre Shopify$t$, $t$Salut [Prénom],

Merci pour notre échange tout à l'heure !

Comme promis, je t'envoie quelques visuels de Parcel. On a créé un vendeur IA qui permet aux visiteurs de dire simplement ce qu'ils cherchent, de comparer les produits du catalogue et de recevoir un conseil comme en boutique.

Le plus simple sur Shopify, c'est de l'essayer sur ton thème de test, sans toucher au site en ligne : https://apps.shopify.com/parcel?locale=fr

Et si tu préfères qu'on te montre directement le produit : [Lien Calendly]

À bientôt,
[Signature]$t$, ARRAY[$t$DIRIGEANT$t$, $t$ECOMMERCE$t$]::TEXT[], ARRAY[$t$SHOPIFY$t$]::"CompanyCms"[], TIMESTAMP '2026-10-17 12:00:00' - INTERVAL '16 seconds'
WHERE NOT EXISTS (SELECT 1 FROM "EmailTemplate" WHERE "id" = $t$seed-playbook-16$t$ OR ("name" = $t$Après appel · Shopify confirmé$t$ AND "channel" = 'EMAIL' AND "volet" = 'SALES'));

INSERT INTO "EmailTemplate" ("id", "name", "channel", "volet", "subject", "body", "roles", "cms", "createdAt")
SELECT $t$seed-playbook-17$t$, $t$Après appel · Magento / PrestaShop$t$, 'EMAIL'::"TemplateChannel", 'SALES'::"Volet", $t$Comme convenu — un aperçu de Parcel$t$, $t$Bonjour [Prénom],

Merci pour notre échange. Je vous joins quelques visuels pour que vous puissiez voir ce qu'on construit chez Parcel.

C'est un vendeur IA pour l'e-commerce : le client formule son besoin, l'IA interroge le catalogue, compare les références et le guide jusqu'au bon produit. Sur [Entreprise], je pense notamment à [CAS CLIENT].

Pour [CMS], on commencerait par un test sur votre catalogue, sans chantier d'intégration à ce stade.

Je peux vous faire une démonstration en 20 minutes : [Lien Calendly]

Bonne journée,
[Signature]$t$, ARRAY[$t$ECOMMERCE$t$]::TEXT[], ARRAY[$t$PRESTASHOP$t$, $t$WOOCOMMERCE$t$, $t$MAGENTO$t$, $t$BIGCOMMERCE$t$, $t$WIX$t$, $t$SQUARESPACE$t$, $t$OTHER$t$]::"CompanyCms"[], TIMESTAMP '2026-10-17 12:00:00' - INTERVAL '17 seconds'
WHERE NOT EXISTS (SELECT 1 FROM "EmailTemplate" WHERE "id" = $t$seed-playbook-17$t$ OR ("name" = $t$Après appel · Magento / PrestaShop$t$ AND "channel" = 'EMAIL' AND "volet" = 'SALES'));

INSERT INTO "EmailTemplate" ("id", "name", "channel", "volet", "subject", "body", "roles", "cms", "createdAt")
SELECT $t$seed-playbook-18$t$, $t$Après appel · Décideur orienté ROI$t$, 'EMAIL'::"TemplateChannel", 'SALES'::"Volet", $t$Suite à notre échange — Parcel et potentiel business$t$, $t$Bonjour [Prénom],

Merci pour notre échange. Comme convenu, je vous transmets la présentation de Parcel.

L'idée est simple : donner à vos visiteurs un vrai vendeur IA, capable de comprendre leur besoin, de comparer vos produits et de recommander les bons compléments. Les deux impacts qui m'intéressent chez [Entreprise] sont la conversion et le panier moyen.

Pour construire une première estimation sérieuse, pourriez-vous me transmettre le trafic mensuel, le taux de conversion et le panier moyen ? Ce sera un scénario, pas une promesse de résultat.

On pourra parcourir tout cela lors d'une démo : [Lien Calendly]

Bien à vous,
[Signature]$t$, ARRAY[]::TEXT[], ARRAY[]::"CompanyCms"[], TIMESTAMP '2026-10-17 12:00:00' - INTERVAL '18 seconds'
WHERE NOT EXISTS (SELECT 1 FROM "EmailTemplate" WHERE "id" = $t$seed-playbook-18$t$ OR ("name" = $t$Après appel · Décideur orienté ROI$t$ AND "channel" = 'EMAIL' AND "volet" = 'SALES'));

INSERT INTO "EmailTemplate" ("id", "name", "channel", "volet", "subject", "body", "roles", "cms", "createdAt")
SELECT $t$seed-playbook-19$t$, $t$Après appel · DSI / CTO$t$, 'EMAIL'::"TemplateChannel", 'SALES'::"Volet", $t$Suite à notre appel — architecture et données Parcel$t$, $t$Bonjour [Prénom],

Merci pour votre temps au téléphone.

Parcel est notre moteur IA de recherche et de conseil produit : il comprend les demandes des visiteurs et recommande les références pertinentes à partir des données et règles du marchand.

Je joins quelques vues pour situer le produit. Côté technique, les points à regarder ensemble sont les flux catalogue, variantes, prix/stocks, contexte de page et mesure des interactions. Je préfère les cadrer avec vous plutôt que promettre une intégration « en deux clics ».

Un point de 20 minutes ? [Lien Calendly]

Bien à vous,
[Signature]$t$, ARRAY[$t$TECH$t$]::TEXT[], ARRAY[]::"CompanyCms"[], TIMESTAMP '2026-10-17 12:00:00' - INTERVAL '19 seconds'
WHERE NOT EXISTS (SELECT 1 FROM "EmailTemplate" WHERE "id" = $t$seed-playbook-19$t$ OR ("name" = $t$Après appel · DSI / CTO$t$ AND "channel" = 'EMAIL' AND "volet" = 'SALES'));

INSERT INTO "EmailTemplate" ("id", "name", "channel", "volet", "subject", "body", "roles", "cms", "createdAt")
SELECT $t$seed-playbook-20$t$, $t$Situation · Après échange avec le standard$t$, 'EMAIL'::"TemplateChannel", 'SALES'::"Volet", $t$À transmettre à votre responsable e-commerce — Parcel$t$, $t$Bonjour,

Suite à notre échange téléphonique, pourriez-vous transmettre ce message à la personne en charge du e-commerce chez [Entreprise] ?

Je suis cofondateur de Parcel. Nous avons développé un vendeur IA qui aide les clients d'un site à trouver, comparer et choisir les bons produits à partir du catalogue, comme le ferait un conseiller spécialisé en magasin.

Sur [CATÉGORIE], je pense qu'une démonstration pourrait être intéressante.

Voici mon agenda si la personne souhaite regarder : [Lien Calendly]

Merci beaucoup,
[Signature]$t$, ARRAY[]::TEXT[], ARRAY[]::"CompanyCms"[], TIMESTAMP '2026-10-17 12:00:00' - INTERVAL '20 seconds'
WHERE NOT EXISTS (SELECT 1 FROM "EmailTemplate" WHERE "id" = $t$seed-playbook-20$t$ OR ("name" = $t$Situation · Après échange avec le standard$t$ AND "channel" = 'EMAIL' AND "volet" = 'SALES'));

INSERT INTO "EmailTemplate" ("id", "name", "channel", "volet", "subject", "body", "roles", "cms", "createdAt")
SELECT $t$seed-playbook-21$t$, $t$Confirmation de démo · Rendez-vous fixé$t$, 'EMAIL'::"TemplateChannel", 'SALES'::"Volet", $t$Notre démo Parcel — [DATE]$t$, $t$Bonjour [Prénom],

Merci pour notre échange, notre rendez-vous est bien fixé au [DATE] à [HEURE].

Je vous montrerai Parcel, notre vendeur IA e-commerce, sur [CAS D'USAGE]. L'idée est de voir comment un client peut exprimer son besoin, comparer les produits et avancer vers son achat directement sur votre site.

Si vous avez une vraie demande client particulièrement difficile à traiter, gardez-la pour la démo : ce sera un excellent test.

À [JOUR],
[Signature]$t$, ARRAY[]::TEXT[], ARRAY[]::"CompanyCms"[], TIMESTAMP '2026-10-17 12:00:00' - INTERVAL '21 seconds'
WHERE NOT EXISTS (SELECT 1 FROM "EmailTemplate" WHERE "id" = $t$seed-playbook-21$t$ OR ("name" = $t$Confirmation de démo · Rendez-vous fixé$t$ AND "channel" = 'EMAIL' AND "volet" = 'SALES'));

INSERT INTO "EmailTemplate" ("id", "name", "channel", "volet", "subject", "body", "roles", "cms", "createdAt")
SELECT $t$seed-playbook-22$t$, $t$Mail 2 · Relance 1 · Décideur business$t$, 'EMAIL'::"TemplateChannel", 'SALES'::"Volet", $t$Parcel pour [Entreprise]$t$, $t$Bonjour [Prénom],

Je reviens vers vous avec un exemple plus concret pour [Entreprise].

Aujourd'hui, quelqu'un qui cherche [CAS D'USAGE] doit souvent comprendre seul les différences entre vos références. Parcel, notre vendeur IA, lui pose les bonnes questions et lui propose les produits adaptés, avec une explication claire.

Je pense que ça mérite une démo sur votre univers, ne serait-ce que pour voir jusqu'où l'IA peut aller sur votre catalogue.

15 minutes ici : [Lien Calendly]

Bonne journée,
[Signature]$t$, ARRAY[]::TEXT[], ARRAY[]::"CompanyCms"[], TIMESTAMP '2026-10-17 12:00:00' - INTERVAL '22 seconds'
WHERE NOT EXISTS (SELECT 1 FROM "EmailTemplate" WHERE "id" = $t$seed-playbook-22$t$ OR ("name" = $t$Mail 2 · Relance 1 · Décideur business$t$ AND "channel" = 'EMAIL' AND "volet" = 'SALES'));

INSERT INTO "EmailTemplate" ("id", "name", "channel", "volet", "subject", "body", "roles", "cms", "createdAt")
SELECT $t$seed-playbook-23$t$, $t$Mail 2 · Relance 1 · Shopify$t$, 'EMAIL'::"TemplateChannel", 'SALES'::"Volet", $t$Parcel pour [Entreprise]$t$, $t$Bonjour [Prénom],

Je me permets un petit suivi. L'intérêt de Parcel, ce n'est pas seulement une recherche IA : vos clients peuvent expliquer leur besoin, comparer vos [TYPE DE PRODUITS] et être conseillés jusqu'au panier.

Comme [Entreprise] est sur Shopify, vous pouvez faire un premier essai sur thème brouillon : https://apps.shopify.com/parcel?locale=fr

Si vous préférez voir le résultat avant d'installer quoi que ce soit, je peux vous le montrer : [Lien Calendly]

Bonne journée,
[Signature]$t$, ARRAY[]::TEXT[], ARRAY[$t$SHOPIFY$t$]::"CompanyCms"[], TIMESTAMP '2026-10-17 12:00:00' - INTERVAL '23 seconds'
WHERE NOT EXISTS (SELECT 1 FROM "EmailTemplate" WHERE "id" = $t$seed-playbook-23$t$ OR ("name" = $t$Mail 2 · Relance 1 · Shopify$t$ AND "channel" = 'EMAIL' AND "volet" = 'SALES'));

INSERT INTO "EmailTemplate" ("id", "name", "channel", "volet", "subject", "body", "roles", "cms", "createdAt")
SELECT $t$seed-playbook-24$t$, $t$Mail 2 · Relance 1 · Décideur très senior$t$, 'EMAIL'::"TemplateChannel", 'SALES'::"Volet", $t$Parcel pour [Entreprise]$t$, $t$Bonjour [Prénom],

Je voulais simplement vous donner un exemple de ce que nous construisons avec Parcel : une IA qui prend en charge le conseil produit, de la question initiale jusqu'à une sélection justifiée dans le catalogue.

Sur [Entreprise], [CAS D'USAGE PRÉCIS] me semble être une application intéressante, notamment pour la conversion des visiteurs indécis.

Si le sujet IA commerce est d'actualité pour vous, je peux vous le montrer sans passer par un long deck : [Lien Calendly]

Bien cordialement,
[Signature]$t$, ARRAY[$t$DIRIGEANT$t$, $t$DIGITAL$t$]::TEXT[], ARRAY[]::"CompanyCms"[], TIMESTAMP '2026-10-17 12:00:00' - INTERVAL '24 seconds'
WHERE NOT EXISTS (SELECT 1 FROM "EmailTemplate" WHERE "id" = $t$seed-playbook-24$t$ OR ("name" = $t$Mail 2 · Relance 1 · Décideur très senior$t$ AND "channel" = 'EMAIL' AND "volet" = 'SALES'));

INSERT INTO "EmailTemplate" ("id", "name", "channel", "volet", "subject", "body", "roles", "cms", "createdAt")
SELECT $t$seed-playbook-25$t$, $t$Mail 3 · Relance 2 · Scénario client$t$, 'EMAIL'::"TemplateChannel", 'SALES'::"Volet", $t$Parcel pour [Entreprise]$t$, $t$Bonjour [Prénom],

Pour rendre Parcel moins abstrait, imaginez un client qui écrit : « [Question client] ».

Notre IA ne lui renvoie pas juste une liste de produits : elle lui demande ce qui compte, confronte les références pertinentes et lui explique ce qu'elle recommande. C'est là que la différence se voit vraiment.

Je peux vous faire jouer ce scénario en direct sur [CATÉGORIE] : [Lien Calendly]

Bonne journée,
[Signature]$t$, ARRAY[]::TEXT[], ARRAY[]::"CompanyCms"[], TIMESTAMP '2026-10-17 12:00:00' - INTERVAL '25 seconds'
WHERE NOT EXISTS (SELECT 1 FROM "EmailTemplate" WHERE "id" = $t$seed-playbook-25$t$ OR ("name" = $t$Mail 3 · Relance 2 · Scénario client$t$ AND "channel" = 'EMAIL' AND "volet" = 'SALES'));

INSERT INTO "EmailTemplate" ("id", "name", "channel", "volet", "subject", "body", "roles", "cms", "createdAt")
SELECT $t$seed-playbook-26$t$, $t$Mail 3 · Relance 2 · DSI / CTO$t$, 'EMAIL'::"TemplateChannel", 'SALES'::"Volet", $t$Parcel pour [Entreprise]$t$, $t$Bonjour [Prénom],

Je reviens vers vous une dernière fois concernant Parcel, notre IA de recherche et de conseil produit connectée au catalogue marchand.

Avant toute intégration, nous pouvons montrer comment le moteur traite des demandes complexes à partir d'un export catalogue. Cela permet de juger le produit, puis seulement de parler architecture, sécurité et données.

Si vous souhaitez regarder cela côté technique, voici mon agenda : [Lien Calendly]

Bien à vous,
[Signature]$t$, ARRAY[$t$TECH$t$]::TEXT[], ARRAY[]::"CompanyCms"[], TIMESTAMP '2026-10-17 12:00:00' - INTERVAL '26 seconds'
WHERE NOT EXISTS (SELECT 1 FROM "EmailTemplate" WHERE "id" = $t$seed-playbook-26$t$ OR ("name" = $t$Mail 3 · Relance 2 · DSI / CTO$t$ AND "channel" = 'EMAIL' AND "volet" = 'SALES'));

INSERT INTO "EmailTemplate" ("id", "name", "channel", "volet", "subject", "body", "roles", "cms", "createdAt")
SELECT $t$seed-playbook-27$t$, $t$Mail 3 · Relance 3 · Clôture élégante$t$, 'EMAIL'::"TemplateChannel", 'SALES'::"Volet", $t$Parcel pour [Entreprise]$t$, $t$Bonjour [Prénom],

Je ne vais pas multiplier les relances.

Je vous avais écrit au sujet de Parcel, notre vendeur IA qui aide les visiteurs à chercher, comparer et choisir dans le catalogue d'un marchand, au lieu de les laisser seuls face aux filtres.

Si ce n'est pas le moment chez [Entreprise], je comprends tout à fait. Et si vous souhaitez le découvrir plus tard, la démo est ici : [Lien Calendly]

Bonne continuation,
[Signature]$t$, ARRAY[]::TEXT[], ARRAY[]::"CompanyCms"[], TIMESTAMP '2026-10-17 12:00:00' - INTERVAL '27 seconds'
WHERE NOT EXISTS (SELECT 1 FROM "EmailTemplate" WHERE "id" = $t$seed-playbook-27$t$ OR ("name" = $t$Mail 3 · Relance 3 · Clôture élégante$t$ AND "channel" = 'EMAIL' AND "volet" = 'SALES'));

INSERT INTO "EmailTemplate" ("id", "name", "channel", "volet", "subject", "body", "roles", "cms", "createdAt")
SELECT $t$seed-playbook-28$t$, $t$Situation · Appel resté sans suite$t$, 'EMAIL'::"TemplateChannel", 'SALES'::"Volet", $t$Notre échange sur Parcel$t$, $t$Bonjour [Prénom],

Je reviens vers vous à la suite de notre appel. Je pensais à l'exemple de [CAS D'USAGE] chez [Entreprise] : c'est typiquement le genre de choix où les clients ont besoin d'un vrai conseil.

Parcel est notre vendeur IA : il comprend la demande, compare le catalogue et accompagne le client dans sa décision, directement sur le site.

Si le sujet vous intéresse toujours, je peux vous faire une démo très concrète : [Lien Calendly]

Bonne journée,
[Signature]$t$, ARRAY[]::TEXT[], ARRAY[]::"CompanyCms"[], TIMESTAMP '2026-10-17 12:00:00' - INTERVAL '28 seconds'
WHERE NOT EXISTS (SELECT 1 FROM "EmailTemplate" WHERE "id" = $t$seed-playbook-28$t$ OR ("name" = $t$Situation · Appel resté sans suite$t$ AND "channel" = 'EMAIL' AND "volet" = 'SALES'));

INSERT INTO "EmailTemplate" ("id", "name", "channel", "volet", "subject", "body", "roles", "cms", "createdAt")
SELECT $t$seed-playbook-29$t$, $t$Situation · Face à un concurrent en place$t$, 'EMAIL'::"TemplateChannel", 'SALES'::"Volet", $t$Parcel — un vrai test face à [Concurrent]$t$, $t$Bonjour [Prénom],

Je sais que vous êtes déjà équipés de [Concurrent]. Mon idée n'est pas de vous faire changer d'outil pour le principe.

J'aimerais plutôt vous montrer Parcel, notre IA spécialisée dans le choix produit. Prenons la même question client — « [Question client] » — et regardons comment chaque solution l'aide à comparer et à acheter.

Ça permettra de voir rapidement s'il y a une différence utile pour [Entreprise].

Une démo de 15 minutes ? [Lien Calendly]

Bien à vous,
[Signature]$t$, ARRAY[]::TEXT[], ARRAY[]::"CompanyCms"[], TIMESTAMP '2026-10-17 12:00:00' - INTERVAL '29 seconds'
WHERE NOT EXISTS (SELECT 1 FROM "EmailTemplate" WHERE "id" = $t$seed-playbook-29$t$ OR ("name" = $t$Situation · Face à un concurrent en place$t$ AND "channel" = 'EMAIL' AND "volet" = 'SALES'));

INSERT INTO "EmailTemplate" ("id", "name", "channel", "volet", "subject", "body", "roles", "cms", "createdAt")
SELECT $t$seed-playbook-30$t$, $t$Lancement de l'essai · Shopify, thème brouillon$t$, 'EMAIL'::"TemplateChannel", 'SALES'::"Volet", $t$Suite à notre démo — Parcel sur votre Shopify$t$, $t$Salut [Prénom],

Merci encore pour le temps passé sur la démo. J'ai particulièrement retenu [RÉACTION OU QUESTION RÉELLE] : c'est justement là que notre vendeur IA peut apporter quelque chose à [Entreprise].

Comme convenu, on peut maintenant l'installer sur votre thème brouillon pour que l'équipe teste Parcel sur vos propres produits : https://apps.shopify.com/parcel?locale=fr

Je te propose qu'on cale dès maintenant un bilan dans deux semaines. Si le test est concluant, on discutera ensuite d'un pilote payant sur une partie du trafic.

Voici mon agenda : [Lien Calendly]

À bientôt,
[Signature]$t$, ARRAY[]::TEXT[], ARRAY[$t$SHOPIFY$t$]::"CompanyCms"[], TIMESTAMP '2026-10-17 12:00:00' - INTERVAL '30 seconds'
WHERE NOT EXISTS (SELECT 1 FROM "EmailTemplate" WHERE "id" = $t$seed-playbook-30$t$ OR ("name" = $t$Lancement de l'essai · Shopify, thème brouillon$t$ AND "channel" = 'EMAIL' AND "volet" = 'SALES'));

INSERT INTO "EmailTemplate" ("id", "name", "channel", "volet", "subject", "body", "roles", "cms", "createdAt")
SELECT $t$seed-playbook-31$t$, $t$Lancement de l'essai · Sur le catalogue (hors Shopify)$t$, 'EMAIL'::"TemplateChannel", 'SALES'::"Volet", $t$Suite à notre démo — test Parcel sur votre catalogue$t$, $t$Bonjour [Prénom],

Merci pour notre échange. Vos remarques sur [CAS D'USAGE] étaient très utiles, notamment [QUESTION OU RÉSERVE RÉELLE].

La prochaine étape serait de faire tourner Parcel, notre vendeur IA, sur votre catalogue réel pour voir si le conseil et les comparaisons tiennent la route avec vos références.

Pour cela, un export CSV, XML ou JSON avec descriptions, attributs, variantes, prix, stocks, images et URL nous convient. Aucun changement sur le site à ce stade.

On fixe un bilan dès que l'export est disponible, pour décider ensemble de la suite.

Bonne journée,
[Signature]$t$, ARRAY[]::TEXT[], ARRAY[]::"CompanyCms"[], TIMESTAMP '2026-10-17 12:00:00' - INTERVAL '31 seconds'
WHERE NOT EXISTS (SELECT 1 FROM "EmailTemplate" WHERE "id" = $t$seed-playbook-31$t$ OR ("name" = $t$Lancement de l'essai · Sur le catalogue (hors Shopify)$t$ AND "channel" = 'EMAIL' AND "volet" = 'SALES'));

INSERT INTO "EmailTemplate" ("id", "name", "channel", "volet", "subject", "body", "roles", "cms", "createdAt")
SELECT $t$seed-playbook-32$t$, $t$Lancement de l'essai · Grand compte (CEO / board)$t$, 'EMAIL'::"TemplateChannel", 'SALES'::"Volet", $t$Parcel x [Entreprise] — proposition après notre démo$t$, $t$Bonjour [Prénom],

Merci pour notre échange. Les deux situations où Parcel, notre vendeur IA, pourrait être particulièrement utile chez vous sont [CAS 1] et [CAS 2].

Je propose une première validation simple sur votre catalogue, pendant deux semaines, avec des tests concrets et une réunion de bilan déjà fixée. L'objectif est de confirmer la pertinence du produit avant d'engager un pilote payant mesurant l'impact sur les achats.

Je joins une synthèse du périmètre envisagé. Seriez-vous disponible pour le cadrer ensemble ? [Lien Calendly]

Bien à vous,
[Signature]$t$, ARRAY[]::TEXT[], ARRAY[]::"CompanyCms"[], TIMESTAMP '2026-10-17 12:00:00' - INTERVAL '32 seconds'
WHERE NOT EXISTS (SELECT 1 FROM "EmailTemplate" WHERE "id" = $t$seed-playbook-32$t$ OR ("name" = $t$Lancement de l'essai · Grand compte (CEO / board)$t$ AND "channel" = 'EMAIL' AND "volet" = 'SALES'));

INSERT INTO "EmailTemplate" ("id", "name", "channel", "volet", "subject", "body", "roles", "cms", "createdAt")
SELECT $t$seed-playbook-33$t$, $t$Lancement de l'essai · Demande d'export catalogue$t$, 'EMAIL'::"TemplateChannel", 'SALES'::"Volet", $t$Pour lancer le test Parcel sur votre catalogue$t$, $t$Bonjour [Prénom],

Comme convenu, voici ce qu'il nous faudrait pour préparer votre environnement de test Parcel : un export du catalogue (CSV, XML ou JSON), avec si possible titres, descriptions, attributs, variantes, prix, stocks, images et URL produits.

Nous pourrons alors faire travailler notre vendeur IA sur vos vrais produits et tester les questions que vos clients se posent sur [CATÉGORIE].

Dès réception, on vous confirme le périmètre et on cale le bilan de la phase de test.

Merci et à bientôt,
[Signature]$t$, ARRAY[]::TEXT[], ARRAY[]::"CompanyCms"[], TIMESTAMP '2026-10-17 12:00:00' - INTERVAL '33 seconds'
WHERE NOT EXISTS (SELECT 1 FROM "EmailTemplate" WHERE "id" = $t$seed-playbook-33$t$ OR ("name" = $t$Lancement de l'essai · Demande d'export catalogue$t$ AND "channel" = 'EMAIL' AND "volet" = 'SALES'));

INSERT INTO "EmailTemplate" ("id", "name", "channel", "volet", "subject", "body", "roles", "cms", "createdAt")
SELECT $t$seed-playbook-34$t$, $t$Suivi de l'essai · Environnement prêt$t$, 'EMAIL'::"TemplateChannel", 'SALES'::"Volet", $t$Votre environnement Parcel est prêt à tester$t$, $t$Bonjour [Prénom], bonjour [PRÉNOM 2],

Votre vitrine Parcel est prête sur [LIEN DE TEST].

Plutôt que de poser trois questions faciles à l'IA, je vous propose de la mettre vraiment à l'épreuve sur votre métier :
• [QUESTION CLIENT 1]
• [QUESTION CLIENT 2]
• [QUESTION CLIENT 3]

L'objectif est de voir si elle comprend le besoin, compare les bonnes références et sait expliquer ses choix. Tous les retours nous intéressent, surtout ceux où le résultat n'est pas bon.

On fait le point le [DATE] comme prévu.

À bientôt,
[Signature]$t$, ARRAY[]::TEXT[], ARRAY[]::"CompanyCms"[], TIMESTAMP '2026-10-17 12:00:00' - INTERVAL '34 seconds'
WHERE NOT EXISTS (SELECT 1 FROM "EmailTemplate" WHERE "id" = $t$seed-playbook-34$t$ OR ("name" = $t$Suivi de l'essai · Environnement prêt$t$ AND "channel" = 'EMAIL' AND "volet" = 'SALES'));

INSERT INTO "EmailTemplate" ("id", "name", "channel", "volet", "subject", "body", "roles", "cms", "createdAt")
SELECT $t$seed-playbook-35$t$, $t$Suivi de l'essai · Point intermédiaire$t$, 'EMAIL'::"TemplateChannel", 'SALES'::"Volet", $t$Votre retour sur les tests Parcel$t$, $t$Bonjour [Prénom],

Avez-vous eu l'occasion de tester Parcel sur [CATÉGORIE] ?

Ce qui m'intéresse surtout, c'est de savoir si notre IA se comporte comme un bon vendeur : est-ce qu'elle comprend la demande, pose les bonnes questions et recommande les références qui ont du sens pour vous ?

Si vous avez une ou deux conversations réussies et une où ça coince, envoyez-les-moi. Nous pourrons travailler sur du concret avant notre bilan du [DATE].

À bientôt,
[Signature]$t$, ARRAY[]::TEXT[], ARRAY[]::"CompanyCms"[], TIMESTAMP '2026-10-17 12:00:00' - INTERVAL '35 seconds'
WHERE NOT EXISTS (SELECT 1 FROM "EmailTemplate" WHERE "id" = $t$seed-playbook-35$t$ OR ("name" = $t$Suivi de l'essai · Point intermédiaire$t$ AND "channel" = 'EMAIL' AND "volet" = 'SALES'));

INSERT INTO "EmailTemplate" ("id", "name", "channel", "volet", "subject", "body", "roles", "cms", "createdAt")
SELECT $t$seed-playbook-36$t$, $t$Proposition · Suite aux tests (P1 payant)$t$, 'EMAIL'::"TemplateChannel", 'SALES'::"Volet", $t$Suite aux tests Parcel — proposition de pilote$t$, $t$Bonjour [Prénom],

Les tests sur votre catalogue ont permis de valider [CE QUI FONCTIONNE] et de voir ce qu'il reste à ajuster sur [POINT PRÉCIS]. Merci pour les retours de l'équipe.

La prochaine question est business : notre vendeur IA aide-t-il réellement vos visiteurs à mieux choisir et à acheter davantage ? Pour le mesurer, je vous propose un pilote en production limitée, sur [PÉRIMÈTRE], pendant [DURÉE], pour [BUDGET] HT.

Nous fixerons ensemble les KPI et une date de bilan avec le décideur avant de démarrer. Je joins le cadrage proposé.

On le parcourt ensemble ? [Lien Calendly]

Bien à vous,
[Signature]$t$, ARRAY[]::TEXT[], ARRAY[]::"CompanyCms"[], TIMESTAMP '2026-10-17 12:00:00' - INTERVAL '36 seconds'
WHERE NOT EXISTS (SELECT 1 FROM "EmailTemplate" WHERE "id" = $t$seed-playbook-36$t$ OR ("name" = $t$Proposition · Suite aux tests (P1 payant)$t$ AND "channel" = 'EMAIL' AND "volet" = 'SALES'));

INSERT INTO "EmailTemplate" ("id", "name", "channel", "volet", "subject", "body", "roles", "cms", "createdAt")
SELECT $t$seed-playbook-37$t$, $t$Proposition · Shopify, test sur vrais visiteurs$t$, 'EMAIL'::"TemplateChannel", 'SALES'::"Volet", $t$Et si on testait Parcel auprès de vos vrais visiteurs ?$t$, $t$Salut [Prénom],

La démo sur le thème brouillon a permis de voir ce que notre vendeur IA apporte sur [CAS TESTÉ]. Maintenant, le plus intéressant est de voir ce que les clients en font vraiment.

Sur Shopify, l'installation étant déjà en place, je te propose un pilote simple : [DURÉE] sur une partie du trafic, avec un budget de [PRIX] HT et un suivi de l'usage, de la conversion et du panier.

On décide des critères de succès et de la suite avant de lancer le test.

Tu as 15 minutes pour le cadrer ? [Lien Calendly]

À bientôt,
[Signature]$t$, ARRAY[]::TEXT[], ARRAY[$t$SHOPIFY$t$]::"CompanyCms"[], TIMESTAMP '2026-10-17 12:00:00' - INTERVAL '37 seconds'
WHERE NOT EXISTS (SELECT 1 FROM "EmailTemplate" WHERE "id" = $t$seed-playbook-37$t$ OR ("name" = $t$Proposition · Shopify, test sur vrais visiteurs$t$ AND "channel" = 'EMAIL' AND "volet" = 'SALES'));

INSERT INTO "EmailTemplate" ("id", "name", "channel", "volet", "subject", "body", "roles", "cms", "createdAt")
SELECT $t$seed-playbook-38$t$, $t$Suivi du pilote · Point d'étape (KPI)$t$, 'EMAIL'::"TemplateChannel", 'SALES'::"Volet", $t$Point pilote Parcel — ce qu'on observe$t$, $t$Bonjour [Prénom],

Petit point sur le pilote de notre vendeur IA :
• [NOMBRE] sessions exposées ; [TAUX D'UTILISATION] d'utilisation.
• [RÉSULTAT PRODUIT OBSERVABLE] sur les demandes [CAS D'USAGE].
• [POINT À CORRIGER] identifié et en cours de traitement.

Sur la conversion et le panier, je préfère encore être prudent : [RAISON / VOLUME INSUFFISANT]. On aura une lecture plus sérieuse au bilan du [DATE].

D'ici là, on continue les ajustements prévus.

Bonne journée,
[Signature]$t$, ARRAY[]::TEXT[], ARRAY[]::"CompanyCms"[], TIMESTAMP '2026-10-17 12:00:00' - INTERVAL '38 seconds'
WHERE NOT EXISTS (SELECT 1 FROM "EmailTemplate" WHERE "id" = $t$seed-playbook-38$t$ OR ("name" = $t$Suivi du pilote · Point d'étape (KPI)$t$ AND "channel" = 'EMAIL' AND "volet" = 'SALES'));

INSERT INTO "EmailTemplate" ("id", "name", "channel", "volet", "subject", "body", "roles", "cms", "createdAt")
SELECT $t$seed-playbook-39$t$, $t$Suivi du pilote · Synthèse pour le comité$t$, 'EMAIL'::"TemplateChannel", 'SALES'::"Volet", $t$Parcel x [Entreprise] — l'essentiel pour votre comité$t$, $t$Bonjour [Prénom],

Pour votre comité du [DATE], je vous partage une synthèse courte du projet Parcel.

Notre proposition : utiliser l'IA comme un vrai vendeur sur votre site, capable de comprendre une demande complexe et de guider le client parmi vos références.

Voici les points à retenir :
• Ce que vos équipes ont réellement testé : [FAITS].
• Les questions encore ouvertes : [RISQUES / LIMITES].
• L'étape que nous proposons : [PILOTE / DURÉE / BUDGET / KPI].

Je joins une page récapitulative, que vous pouvez transmettre telle quelle. Si le comité souhaite creuser un point avant de décider, je suis disponible.

Bien à vous,
[Signature]$t$, ARRAY[]::TEXT[], ARRAY[]::"CompanyCms"[], TIMESTAMP '2026-10-17 12:00:00' - INTERVAL '39 seconds'
WHERE NOT EXISTS (SELECT 1 FROM "EmailTemplate" WHERE "id" = $t$seed-playbook-39$t$ OR ("name" = $t$Suivi du pilote · Synthèse pour le comité$t$ AND "channel" = 'EMAIL' AND "volet" = 'SALES'));

INSERT INTO "EmailTemplate" ("id", "name", "channel", "volet", "subject", "body", "roles", "cms", "createdAt")
SELECT $t$seed-playbook-40$t$, $t$Suivi du pilote · Après refus du board$t$, 'EMAIL'::"TemplateChannel", 'SALES'::"Volet", $t$Une idée pour continuer à tester Parcel$t$, $t$Bonjour [Prénom], bonjour [PRÉNOM 2],

Merci encore pour le temps que vous avez consacré aux tests et pour avoir présenté Parcel au board.

J'ai bien compris que vous privilégiez pour l'instant le développement d'une solution IA en interne. Une idée : faire tourner Parcel sur une partie limitée du trafic, avec un budget adapté, pour recueillir dès maintenant des demandes clients réelles et voir les cas où l'IA aide à vendre — ou échoue.

Ces enseignements pourraient nourrir votre propre réflexion, sans remettre en cause votre projet.

Si vous pensez que cela vaut la peine d'être soumis à la direction, on peut en parler rapidement : [Lien Calendly]

À bientôt,
[Signature]$t$, ARRAY[]::TEXT[], ARRAY[]::"CompanyCms"[], TIMESTAMP '2026-10-17 12:00:00' - INTERVAL '40 seconds'
WHERE NOT EXISTS (SELECT 1 FROM "EmailTemplate" WHERE "id" = $t$seed-playbook-40$t$ OR ("name" = $t$Suivi du pilote · Après refus du board$t$ AND "channel" = 'EMAIL' AND "volet" = 'SALES'));

INSERT INTO "EmailTemplate" ("id", "name", "channel", "volet", "subject", "body", "roles", "cms", "createdAt")
SELECT $t$seed-playbook-41$t$, $t$No-show · Première absence$t$, 'EMAIL'::"TemplateChannel", 'SALES'::"Volet", $t$On décale notre démo Parcel ?$t$, $t$Bonjour [Prénom],

Nous nous sommes manqués sur le créneau prévu aujourd'hui. J'imagine que la journée a été chargée.

Si le sujet vous intéresse toujours, je peux vous montrer Parcel : notre vendeur IA aide les clients à choisir dans un catalogue e-commerce en partant de leurs besoins, pas seulement de mots-clés.

Voici mon agenda pour reprendre un créneau : [Lien Calendly]

Bonne journée,
[Signature]$t$, ARRAY[]::TEXT[], ARRAY[]::"CompanyCms"[], TIMESTAMP '2026-10-17 12:00:00' - INTERVAL '41 seconds'
WHERE NOT EXISTS (SELECT 1 FROM "EmailTemplate" WHERE "id" = $t$seed-playbook-41$t$ OR ("name" = $t$No-show · Première absence$t$ AND "channel" = 'EMAIL' AND "volet" = 'SALES'));

INSERT INTO "EmailTemplate" ("id", "name", "channel", "volet", "subject", "body", "roles", "cms", "createdAt")
SELECT $t$seed-playbook-42$t$, $t$No-show · Absences répétées$t$, 'EMAIL'::"TemplateChannel", 'SALES'::"Volet", $t$Je vous laisse revenir vers moi$t$, $t$Bonjour [Prénom],

Comme nos deux rendez-vous n'ont pas pu avoir lieu, je me dis que ce n'est peut-être pas le bon moment.

Je ne vous relance pas davantage. Si vous souhaitez un jour voir Parcel, notre IA qui conseille les clients directement dans le catalogue d'un marchand, voici mon agenda : [Lien Calendly]

Bonne continuation,
[Signature]$t$, ARRAY[]::TEXT[], ARRAY[]::"CompanyCms"[], TIMESTAMP '2026-10-17 12:00:00' - INTERVAL '42 seconds'
WHERE NOT EXISTS (SELECT 1 FROM "EmailTemplate" WHERE "id" = $t$seed-playbook-42$t$ OR ("name" = $t$No-show · Absences répétées$t$ AND "channel" = 'EMAIL' AND "volet" = 'SALES'));

INSERT INTO "EmailTemplate" ("id", "name", "channel", "volet", "subject", "body", "roles", "cms", "createdAt")
SELECT $t$seed-playbook-43$t$, $t$Objection · On a déjà un chatbot$t$, 'EMAIL'::"TemplateChannel", 'SALES'::"Volet", $t$Parcel et [Concurrent] : comparons sur un vrai achat$t$, $t$Bonjour [Prénom],

Je comprends tout à fait : vous avez déjà [Concurrent] pour répondre aux questions de vos clients.

Là où j'aimerais vous montrer Parcel, c'est sur le choix produit. Notre vendeur IA peut partir d'une demande comme « [Question client] », affiner les besoins, comparer plusieurs références et expliquer laquelle choisir.

Plutôt que de débattre des fonctionnalités, on pourrait tester exactement la même demande sur les deux solutions. En 15 minutes, la différence — ou son absence — sera visible.

Voici mon agenda : [Lien Calendly]

Bien à vous,
[Signature]$t$, ARRAY[]::TEXT[], ARRAY[]::"CompanyCms"[], TIMESTAMP '2026-10-17 12:00:00' - INTERVAL '43 seconds'
WHERE NOT EXISTS (SELECT 1 FROM "EmailTemplate" WHERE "id" = $t$seed-playbook-43$t$ OR ("name" = $t$Objection · On a déjà un chatbot$t$ AND "channel" = 'EMAIL' AND "volet" = 'SALES'));

INSERT INTO "EmailTemplate" ("id", "name", "channel", "volet", "subject", "body", "roles", "cms", "createdAt")
SELECT $t$seed-playbook-44$t$, $t$Objection · Pas le budget$t$, 'EMAIL'::"TemplateChannel", 'SALES'::"Volet", $t$Et si on limitait le test Parcel à [CATÉGORIE] ?$t$, $t$Bonjour [Prénom],

Je comprends que le budget soit un sujet. Et je suis d'accord : ajouter « un outil IA » sans impact mesurable n'aurait pas d'intérêt.

Ce que je vous propose, c'est de tester notre vendeur IA sur un périmètre restreint : [CATÉGORIE], [TRAFIC / DURÉE], un budget plafonné de [PRIX] HT et des KPI fixés à l'avance.

Si le conseil apporté aux clients ne se traduit pas en valeur pour [Entreprise], on n'élargit pas.

Je peux vous montrer le cadrage : [Lien Calendly]

Bien à vous,
[Signature]$t$, ARRAY[]::TEXT[], ARRAY[]::"CompanyCms"[], TIMESTAMP '2026-10-17 12:00:00' - INTERVAL '44 seconds'
WHERE NOT EXISTS (SELECT 1 FROM "EmailTemplate" WHERE "id" = $t$seed-playbook-44$t$ OR ("name" = $t$Objection · Pas le budget$t$ AND "channel" = 'EMAIL' AND "volet" = 'SALES'));

INSERT INTO "EmailTemplate" ("id", "name", "channel", "volet", "subject", "body", "roles", "cms", "createdAt")
SELECT $t$seed-playbook-45$t$, $t$Objection · Pas prioritaire$t$, 'EMAIL'::"TemplateChannel", 'SALES'::"Volet", $t$Bien noté pour le calendrier$t$, $t$Bonjour [Prénom],

Merci pour votre réponse, c'est bien noté pour [PÉRIODE].

Je garde en tête le cas [CAS D'USAGE] chez [Entreprise] : c'est typiquement là où Parcel, notre vendeur IA, pourrait aider les visiteurs à comparer les produits et à faire leur choix.

Je ne vous solliciterai pas avant l'échéance convenue. Et si le sujet revient entre-temps, vous trouverez mon agenda ici : [Lien Calendly]

Bonne continuation,
[Signature]$t$, ARRAY[]::TEXT[], ARRAY[]::"CompanyCms"[], TIMESTAMP '2026-10-17 12:00:00' - INTERVAL '45 seconds'
WHERE NOT EXISTS (SELECT 1 FROM "EmailTemplate" WHERE "id" = $t$seed-playbook-45$t$ OR ("name" = $t$Objection · Pas prioritaire$t$ AND "channel" = 'EMAIL' AND "volet" = 'SALES'));

INSERT INTO "EmailTemplate" ("id", "name", "channel", "volet", "subject", "body", "roles", "cms", "createdAt")
SELECT $t$seed-playbook-46$t$, $t$Objection · Concurrent sous contrat$t$, 'EMAIL'::"TemplateChannel", 'SALES'::"Volet", $t$Merci pour votre retour$t$, $t$Bonjour [Prénom],

Merci pour votre réponse, je comprends parfaitement votre engagement avec [Concurrent].

Notre approche avec Parcel porte surtout sur l'IA au service du choix produit : aider le client à comparer, à se décider et à compléter son panier. Ce sera peut-être un sujet intéressant à regarder quand vous réévaluerez votre équipement.

Je ne vous relancerai pas à court terme. Si vous souhaitez refaire un point autour de [DATE CONVENUE], ce sera avec plaisir.

Bonne journée,
[Signature]$t$, ARRAY[]::TEXT[], ARRAY[]::"CompanyCms"[], TIMESTAMP '2026-10-17 12:00:00' - INTERVAL '46 seconds'
WHERE NOT EXISTS (SELECT 1 FROM "EmailTemplate" WHERE "id" = $t$seed-playbook-46$t$ OR ("name" = $t$Objection · Concurrent sous contrat$t$ AND "channel" = 'EMAIL' AND "volet" = 'SALES'));

INSERT INTO "EmailTemplate" ("id", "name", "channel", "volet", "subject", "body", "roles", "cms", "createdAt")
SELECT $t$seed-playbook-47$t$, $t$Partenariat · Agence ou intégrateur$t$, 'EMAIL'::"TemplateChannel", 'SALES'::"Volet", $t$Une offre IA concrète à proposer à vos marchands$t$, $t$Bonjour [Prénom],

Je vous écris car vous accompagnez des e-commerçants sur [CMS / VERTICALE], souvent avec des catalogues où le conseil produit fait vraiment la différence.

Avec Parcel, nous avons développé un vendeur IA qui comprend les besoins des visiteurs, compare les références et recommande les bons produits directement sur leur boutique.

Je pense qu'il y a un vrai complément entre votre expertise intégration et notre produit. L'idée serait de proposer ensemble quelque chose de visible en démo, pas une promesse IA de plus.

Ouverts à un échange de 20 minutes ? [Lien Calendly]

Bien à vous,
[Signature]$t$, ARRAY[]::TEXT[], ARRAY[]::"CompanyCms"[], TIMESTAMP '2026-10-17 12:00:00' - INTERVAL '47 seconds'
WHERE NOT EXISTS (SELECT 1 FROM "EmailTemplate" WHERE "id" = $t$seed-playbook-47$t$ OR ("name" = $t$Partenariat · Agence ou intégrateur$t$ AND "channel" = 'EMAIL' AND "volet" = 'SALES'));

INSERT INTO "EmailTemplate" ("id", "name", "channel", "volet", "subject", "body", "roles", "cms", "createdAt")
SELECT $t$seed-playbook-48$t$, $t$Situation · Renvoi vers le bon interlocuteur$t$, 'EMAIL'::"TemplateChannel", 'SALES'::"Volet", $t$À l'attention de [RESPONSABLE E-COMMERCE] — Parcel$t$, $t$Bonjour [Prénom],

Je vous contacte à la suite de [APPEL / INTRODUCTION]. On m'a indiqué que vous étiez la bonne personne pour parler expérience d'achat sur [Entreprise].

Je suis cofondateur de Parcel : notre vendeur IA aide les clients à décrire ce qu'ils cherchent, compare les produits du catalogue et les conseille comme le ferait un bon vendeur en magasin.

Je pensais notamment à [CAS D'USAGE], sur lequel je peux vous montrer une démonstration très concrète : [Lien Calendly]

Si quelqu'un d'autre suit le sujet chez vous, pourriez-vous m'orienter vers cette personne ?

Merci,
[Signature]$t$, ARRAY[]::TEXT[], ARRAY[]::"CompanyCms"[], TIMESTAMP '2026-10-17 12:00:00' - INTERVAL '48 seconds'
WHERE NOT EXISTS (SELECT 1 FROM "EmailTemplate" WHERE "id" = $t$seed-playbook-48$t$ OR ("name" = $t$Situation · Renvoi vers le bon interlocuteur$t$ AND "channel" = 'EMAIL' AND "volet" = 'SALES'));
