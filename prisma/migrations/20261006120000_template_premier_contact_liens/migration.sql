-- Modèle de premier mail avec les liens Calendly et Shopify déjà dedans (ajouté une seule fois, modifiable dans Gestion › Modèles).
INSERT INTO "EmailTemplate" ("id", "name", "channel", "volet", "subject", "body", "createdAt")
VALUES ('tpl_premier_contact_liens', 'Premier contact (liens Calendly + Shopify)', 'EMAIL', 'SALES', '[Entreprise] × Parcel', 'Bonjour [Prénom],

En parcourant le catalogue de [Entreprise], j''ai remarqué que le choix d''équipement demande un vrai niveau d''expertise pour vos clients.

C''est exactement pour ça qu''on a créé Parcel : un conseiller de vente IA intégré au site e-commerce, qui guide le visiteur, compare les références et recommande les bons produits selon son besoin précis.

On travaille déjà avec des acteurs comme Decathlon ou Tonton Outdoor pour booster leur taux de conversion sur des catalogues complexes.

[Entreprise] étant sur Shopify, vous pouvez [tester rapidement et gratuitement l’application sur un thème de test, sans engagement](https://apps.shopify.com/parcel?locale=fr).

[Un échange de 10 minutes pour voir si le produit s''adapterait à [Entreprise]](https://calendly.com/vianney-parcel-ia/30min?month=2026-10&date=2026-10-15) ?

Bonne journée,
[Signature]', CURRENT_TIMESTAMP)
ON CONFLICT ("id") DO NOTHING;
