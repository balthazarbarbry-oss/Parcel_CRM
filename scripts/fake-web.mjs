// Faux web pour tester le remplissage automatique de la création de fiche SANS jamais toucher un vrai service :
//  - 54331 : faux annuaire des entreprises (/search) + faux site Shopify (260 produits)
//  - 54332 : faux site WooCommerce (57 produits)
//  - 54333 : faux site PrestaShop (30 produits dans le plan de site, menu de vélos et de cyclisme)
// Le CRM de test (scripts/dev-test.sh) pointe dessus via ENTREPRISES_API_BASE et ALLOW_PRIVATE_FETCH_PORTS.
import http from "node:http";

export const FAKE_WEB_PORTS = { shopify: 54331, woo: 54332, presta: 54333, legal: 54334 };

const social = `
  <a href="https://www.linkedin.com/company/casambu/">LinkedIn</a>
  <a href="https://www.instagram.com/casambu.officiel/">Instagram</a>
  <a href="https://www.facebook.com/casambu">Facebook</a>
  <a href="https://www.facebook.com/sharer/sharer.php?u=x">Partager</a>
  <a href="https://www.linkedin.com/in/quelquun/">Profil perso</a>`;

const registry = {
  results: [
    {
      siren: "900315151",
      nom_complet: "CASAMBU",
      nom_raison_sociale: "CASAMBU",
      activite_principale: "47.64Z",
      tranche_effectif_salarie: "01",
      categorie_entreprise: "PME",
      siege: { numero_voie: "12", type_voie: "RUE", libelle_voie: "DE LA PAIX", code_postal: "75002", libelle_commune: "PARIS", activite_principale: "47.64Z" },
      dirigeants: [
        { nom: "SOCIETE HOLDING", type_dirigeant: "personne morale", denomination: "HOLDING PEEL", qualite: "Président" },
        // Listé parmi les dirigeants par l'annuaire, jamais ajouté comme contact.
        { nom: "AUDIT", prenoms: "PAUL", qualite: "Commissaire aux comptes titulaire", type_dirigeant: "personne physique" },
        { nom: "PEEL", prenoms: "ORIANA, MARIE", qualite: "Gérant", type_dirigeant: "personne physique" },
      ],
      finances: { 2022: { ca: 98000, resultat_net: 4000 }, 2023: { ca: 152000, resultat_net: 9000 } },
    },
  ],
};

function shopify(req, res) {
  const url = new URL(req.url, "http://x");
  if (url.pathname === "/search") {
    const q = url.searchParams.get("q");
    res.writeHead(200, { "content-type": "application/json" });
    // Recherche par SIREN, ou par nom exact (retrouver le SIREN d'une boutique connue par son seul site).
    // 443061841 : comptes publiés sans chiffre d'affaires, seulement le résultat net (dernière année : perte).
    if (q === "443061841")
      return res.end(
        JSON.stringify({ results: [{ siren: "443061841", nom_complet: "SANS CA", nom_raison_sociale: "SANS CA", finances: { 2022: { ca: null, resultat_net: 5000 }, 2023: { ca: null, resultat_net: -12000 } } }] })
      );
    // Homonymes : « Boutique Homonyme » à Paris (75) et à Lyon (69) ; seul le filtre de département (?departement=) les départage.
    const homonym = (siren, postal, city) => ({ siren, nom_complet: "BOUTIQUE HOMONYME", nom_raison_sociale: "BOUTIQUE HOMONYME", siege: { code_postal: postal, libelle_commune: city } });
    const dept = url.searchParams.get("departement");
    if (q?.toLowerCase() === "boutique homonyme") return res.end(JSON.stringify({ results: [homonym("401000005", "75001", "PARIS"), homonym("401000013", "69003", "LYON")].filter((r) => !dept || r.siege.code_postal.startsWith(dept)) }));
    if (q === "401000047") return res.end(JSON.stringify({ results: [{ siren: "401000047", nom_complet: "ATELIER PROFOND", nom_raison_sociale: "ATELIER PROFOND", finances: { 2024: { ca: 1200000, resultat_net: 40000 } } }] }));
    if (q === "401000013") return res.end(JSON.stringify({ results: [{ ...homonym("401000013", "69003", "LYON"), finances: { 2023: { ca: 2500000, resultat_net: 80000 } } }] }));
    // 401000021 : l'annuaire n'a que le résultat net, Pappers a le CA.
    if (q === "401000021") return res.end(JSON.stringify({ results: [{ siren: "401000021", nom_complet: "CA CHEZ PAPPERS", nom_raison_sociale: "CA CHEZ PAPPERS", finances: { 2023: { ca: null, resultat_net: 30000 } } }] }));
    return res.end(JSON.stringify(q === "900315151" || q?.toLowerCase() === "casambu" ? registry : { results: [] }));
  }
  // Faux Pappers (fiche par SIREN) : 812345676, absent du faux annuaire, connu de Pappers seulement ; 401000021, dont seul Pappers a le CA.
  if (url.pathname === "/v2/entreprise") {
    const pappers = {
      812345676: {
        siren: "812345676",
        nom_entreprise: "ATELIER VELO TEST",
        denomination: "ATELIER VELO TEST",
        code_naf: "47.91B",
        tranche_effectif: "3 à 5 salariés",
        siege: { adresse_ligne_1: "5 RUE DU TEST", code_postal: "69001", ville: "LYON" },
        finances: [{ annee: 2024, chiffre_affaires: 420000, resultat: 12000 }],
        representants: [
          { nom: "COMPTA", prenom: "LUC", qualite: "Commissaire aux comptes suppléant", personne_morale: false },
          { nom: "DUPONT", prenom: "MARC", qualite: "Président", personne_morale: false },
        ],
      },
      401000021: { siren: "401000021", nom_entreprise: "CA CHEZ PAPPERS", finances: [{ annee: 2024, chiffre_affaires: 750000, resultat: 30000 }] },
    };
    const found = url.searchParams.get("api_token") === "fake-pappers" ? pappers[url.searchParams.get("siren")] : null;
    res.writeHead(found ? 200 : 404, { "content-type": "application/json" });
    return res.end(JSON.stringify(found ?? { error: "introuvable" }));
  }
  // Faux Pappers (recherche par nom) : « Ma Boutique » → un SIREN valide.
  if (url.pathname === "/v2/recherche") {
    res.writeHead(url.searchParams.get("api_token") === "fake-pappers" ? 200 : 401, { "content-type": "application/json" });
    const q = (url.searchParams.get("q") ?? "").toLowerCase();
    return res.end(JSON.stringify(q === "ma boutique" ? { resultats: [{ siren: "732829320", nom_entreprise: "MA BOUTIQUE" }, { siren: "123456789", nom_entreprise: "MA BOUTIQUE DE LYON" }] } : { resultats: [] }));
  }
  if (url.pathname === "/products.json") {
    const page = Number(url.searchParams.get("page") ?? 1);
    const products = page === 1 ? Array.from({ length: 250 }, (_, i) => ({ id: i, variants: [{ price: "20.00" }] })) : page === 2 ? Array.from({ length: 10 }, (_, i) => ({ id: 1000 + i, variants: [{ price: "40.00" }] })) : [];
    res.writeHead(200, { "content-type": "application/json" });
    return res.end(JSON.stringify({ products }));
  }
  res.writeHead(200, { "content-type": "text/html" });
  res.end(`<html><head><title>Accueil – Casambu</title><meta property="og:site_name" content="Casambu"><script src="https://cdn.shopify.com/s/files/x.js"></script></head><body>${social}</body></html>`);
}

function woo(req, res) {
  const url = new URL(req.url, "http://x");
  if (url.pathname === "/mentions-legales") {
    res.writeHead(200, { "content-type": "text/html" });
    // Éditeur (gardé) puis hébergeur (écarté : son email et son numéro ne sont pas ceux de la boutique).
    return res.end(
      `<html><body><h1>Mentions légales</h1><h2>Éditeur</h2><p>Société au capital de 1 000 €, RCS Paris 900 315 151. Tél : 01 23 45 67 89. Email : <a href="mailto:contact@casambu.fr">contact@casambu.fr</a></p>` +
        `<h2>Hébergement</h2><p>OVH SAS, 2 rue Kellermann, 59100 Roubaix. Tél : 09 72 10 10 07. Écrire à support@ovh.com</p></body></html>`
    );
  }
  if (url.pathname === "/wp-json/wc/store/v1/products") {
    res.writeHead(200, { "content-type": "application/json", "x-wp-total": "57" });
    return res.end(JSON.stringify(Array.from({ length: 57 }, (_, i) => ({ id: i, prices: { price: "2500", currency_minor_unit: 2 } }))));
  }
  res.writeHead(200, { "content-type": "text/html" });
  res.end(`<html><head><title>Boutique Woo | Ma Marque Woo</title><link rel="stylesheet" href="/wp-content/plugins/woocommerce/assets/css/x.css"></head><body>${social}<footer><a href="/mentions-legales">Mentions légales</a></footer></body></html>`);
}

// Boutique sans lien vers ses mentions légales : la page PrestaShop par défaut existe, le SIREN n'y figure que dans le numéro de TVA,
// et il est absent de l'annuaire (seul Pappers le connaît). La page d'accueil parle de vélos (secteur Sport & outdoor).
function legalOnly(req, res) {
  const url = new URL(req.url, "http://x");
  res.writeHead(200, { "content-type": "text/html" });
  // Comme un vrai PrestaShop : une requête qui annonce accepter du JSON reçoit une page vide.
  if (/application\/json/.test(req.headers.accept ?? "")) return res.end("");
  // Le même serveur appelé par 127.0.0.1 : une autre boutique, dont les mentions légales ne citent que le SIREN de l'agence qui a fait le site.
  if (req.headers.host?.startsWith("127.0.0.1"))
    return res.end(
      url.pathname === "/mentions-legales"
        ? `<html><body><h1>Mentions légales</h1><p>Boutique Homonyme, 12 rue de Lyon, 69003 Lyon.</p><p>Site réalisé par l'agence Pixel, RCS Lyon 401 000 039.</p></body></html>`
        : `<html><head><title>Boutique Homonyme</title></head><body><a href="/mentions-legales">Mentions légales</a></body></html>`
    );
  // Appelé par deep.localhost : une boutique dont la page de l'éditeur n'est ni liée ni à une adresse habituelle, seulement dans le plan du site ;
  // l'hébergeur y est cité juste avant l'éditeur, et le numéro est écrit avec des espaces fines insécables (entités HTML).
  if (req.headers.host?.startsWith("deep.")) {
    const base = `http://${req.headers.host}`;
    if (url.pathname === "/sitemap.xml")
      return res.end(`<?xml version="1.0"?><sitemapindex><sitemap><loc>${base}/sitemap_products_1.xml</loc></sitemap><sitemap><loc>${base}/sitemap_pages_1.xml?from=1&amp;to=9</loc></sitemap></sitemapindex>`);
    if (url.pathname === "/sitemap_pages_1.xml") return res.end(`<?xml version="1.0"?><urlset><url><loc>${base}/pages/notre-histoire</loc></url><url><loc>${base}/pages/informations-legales</loc></url></urlset>`);
    if (url.pathname === "/pages/informations-legales")
      return res.end(`<html><body><p>Hébergeur : Shopify Inc., 151 O'Connor Street, Ottawa.</p><p>L'&eacute;diteur du site : Atelier Profond SAS, num&eacute;ro d'entreprise : 401&#8239;000&#8239;047.</p></body></html>`);
    return res.end(`<html><head><title>Atelier Profond</title></head><body><a href="/pages/notre-histoire">Notre histoire</a></body></html>`);
  }
  if (url.pathname === "/content/2-mentions-legales")
    return res.end(`<html><body><h1>Mentions légales</h1><p>Atelier Vélo Test SAS. N° TVA intracommunautaire : FR 12 812 345 676.</p></body></html>`);
  return res.end(`<html><head><title>Atelier Vélo Test – vélos, VTT et cyclisme</title></head><body><nav>Vélos de route · VTT · Cyclisme</nav></body></html>`);
}

function presta(port) {
  return (req, res) => {
    const url = new URL(req.url, "http://x");
    const base = `http://localhost:${port}`;
    // Mentions légales : email masqué par Cloudflare et mobile, sans SIREN (celui de la boutique se trouve par Pappers).
    if (url.pathname === "/mentions-legales") {
      res.writeHead(200, { "content-type": "text/html" });
      return res.end(`<html><body><h1>Mentions légales</h1><p>Contact : <a href="/cdn-cgi/l/email-protection" class="__cf_email__" data-cfemail="42202d2c282d37300234272e2d6f322331312b2d2c6c2430">[email protected]</a> · +33 6 12 34 56 78</p></body></html>`);
    }
    if (url.pathname === "/sitemap.xml") {
      res.writeHead(200, { "content-type": "application/xml" });
      return res.end(`<?xml version="1.0"?><sitemapindex><sitemap><loc>${base}/sitemap_pages.xml</loc></sitemap><sitemap><loc>${base}/sitemap_products_1.xml</loc></sitemap></sitemapindex>`);
    }
    if (url.pathname === "/sitemap_products_1.xml") {
      res.writeHead(200, { "content-type": "application/xml" });
      return res.end(`<?xml version="1.0"?><urlset>${Array.from({ length: 30 }, (_, i) => `<url><loc>${base}/p/${i + 1}</loc></url>`).join("")}</urlset>`);
    }
    if (url.pathname === "/sitemap_pages.xml") {
      res.writeHead(200, { "content-type": "application/xml" });
      return res.end(`<?xml version="1.0"?><urlset><url><loc>${base}/cgv</loc></url></urlset>`);
    }
    const p = url.pathname.match(/^\/p\/(\d+)$/);
    if (p) {
      res.writeHead(200, { "content-type": "text/html" });
      return res.end(`<html><head><script type="application/ld+json">{"@context":"https://schema.org","@type":"Product","name":"Produit ${p[1]}","offers":{"@type":"Offer","price":"${10 + Number(p[1])}.00","priceCurrency":"EUR"}}</script></head></html>`);
    }
    res.writeHead(200, { "content-type": "text/html" });
    res.end(`<html><head><title>Ma Boutique</title><meta name="generator" content="PrestaShop"></head><body>
      <nav><a href="/c/1">V&eacute;los &eacute;lectriques</a><a href="/c/2">Accessoires cyclisme</a><a href="/c/3">VTT</a><a href="/cadeau">Carte cadeau</a></nav>
      <footer><a href="/cgv">Cartes bancaires</a><a href="/sav">Service client</a><a href="/jeux">Jeux concours</a></footer></body></html>`);
  };
}

export function startFakeWeb() {
  const servers = [
    http.createServer(shopify).listen(FAKE_WEB_PORTS.shopify),
    http.createServer(woo).listen(FAKE_WEB_PORTS.woo),
    http.createServer(presta(FAKE_WEB_PORTS.presta)).listen(FAKE_WEB_PORTS.presta),
    http.createServer(legalOnly).listen(FAKE_WEB_PORTS.legal),
  ];
  return { close: () => servers.forEach((s) => s.close()) };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  startFakeWeb();
  console.log(`Faux web sur les ports ${Object.values(FAKE_WEB_PORTS).join(", ")}`);
}
