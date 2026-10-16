// Jeu de données fictif pour la base de test locale (jamais pour la production).
// Comptes de test : balthazar / vianney / alexis — mot de passe : test1234
import { randomBytes, scryptSync } from "node:crypto";

if (!process.env.DATABASE_URL?.includes("localhost:54329")) {
  console.error("Refus : ce script ne s'exécute que sur la base de test locale (localhost:54329).");
  process.exit(1);
}

const prismaModule = await import("../src/generated/prisma/index.js");
const { PrismaClient } = prismaModule.default ?? prismaModule;
const prisma = new PrismaClient();

const hash = (pw) => {
  const salt = randomBytes(16).toString("hex");
  return `${salt}:${scryptSync(pw, salt, 64).toString("hex")}`;
};

const day = (offset, hour = 9, minute = 0) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  d.setHours(hour, minute, 0, 0);
  return d;
};

const SECTORS = ["Sport & outdoor", "Mode", "Maison & déco", "Beauté", "High-tech", "Épicerie fine"];
const CITIES = [
  ["PARIS", "75011", "75"],
  ["LYON", "69002", "69"],
  ["LILLE", "59000", "59"],
  ["BORDEAUX", "33000", "33"],
  ["NANTES", "44000", "44"],
  ["MARSEILLE", "13001", "13"],
];
const STATUSES = ["TO_CONTACT", "TO_CALL", "DEMO_SCHEDULED", "AWAITING_TEST", "TESTING", "PILOT_1", "PILOT_2", "DEPLOYMENT", "ON_HOLD", "LOST"];
const PREFIXES = ["01", "06", "07", "04", "05", "03", "02", "09"];
const CMS = ["SHOPIFY", "PRESTASHOP", "WOOCOMMERCE", "MAGENTO", null];
const RELEVANCE = ["EXTREMELY", "VERY", "MEDIUM", "LOW", null];
const FIRST = ["Johann", "Claire", "Mehdi", "Sophie", "Lucas", "Inès", "Thomas", "Camille", "Hugo", "Léa"];
const LAST = ["Hugot", "Martin", "Benali", "Durand", "Petit", "Moreau", "Laurent", "Girard", "Roux", "Fournier"];
const NAMES = [
  "OD Run", "Au Vieux Campeur Test", "Maison Lumière", "Atelier Nomade", "Belle Peau", "TechNest", "Les Délices d'Anna",
  "Rando Pro", "Chic Parisien", "Casa Verde", "Glow Studio", "PixelShop", "Terroir & Co", "Trail Addict", "Urban Wear",
  "Déco Bohème", "Pure Cosmétique", "Gadget Lab", "Saveurs du Sud", "Surf Côte", "Mode Éthique", "Nid Douillet",
  "Éclat Naturel", "Circuit Store", "Le Panier Bio", "Montagne Shop", "Vintage Room", "Bois & Lin", "Bulle de Soin",
  "Robotik", "Fromagerie Alpine", "Kite Center", "Sneaker Hub", "Atelier Céramique", "Botanica", "Audio Factory",
  "Chocolaterie Rémy", "Vélo Passion", "Linge de Maison", "Ondes Sonores",
];

async function main() {
  const [balthazar, vianney, alexis] = await Promise.all([
    prisma.user.create({ data: { name: "balthazar", displayName: "Balthazar", passwordHash: hash("test1234"), role: "ADMIN", volet: "SALES", email: "balthazar@example.test" } }),
    prisma.user.create({ data: { name: "vianney", displayName: "Vianney", passwordHash: hash("test1234"), role: "ADMIN", volet: "TECH", email: "vianney@example.test" } }),
    prisma.user.create({ data: { name: "alexis", displayName: "Alexis", passwordHash: hash("test1234"), role: "RESTRICTED", volet: "SALES" } }),
  ]);
  const owners = [balthazar, vianney];

  // Compte Gmail fictif : les appels partent vers le faux serveur (scripts/fake-gmail.mjs), jamais vers Google.
  await prisma.googleAccount.create({
    data: {
      userId: balthazar.id,
      purpose: "MAIL",
      email: "balthazar@example.test",
      refreshToken: "fake-refresh-token",
      scope: "https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/gmail.compose https://www.googleapis.com/auth/gmail.readonly",
    },
  });

  // Agenda Google fictif de Balthazar (voir scripts/fake-gmail.mjs).
  await prisma.googleAccount.create({
    data: { userId: balthazar.id, purpose: "CALENDAR", email: "balthazar@example.test", refreshToken: "fake-refresh-token", scope: "https://www.googleapis.com/auth/calendar.events" },
  });

  for (let i = 0; i < NAMES.length; i++) {
    const [city, postalCode, department] = CITIES[i % CITIES.length];
    const status = STATUSES[i % STATUSES.length];
    const owner = i % 5 === 4 ? null : owners[i % 2];
    const first = FIRST[i % FIRST.length];
    const last = LAST[(i * 3) % LAST.length];
    const prefix = PREFIXES[i % PREFIXES.length];
    const phone = `${prefix} ${String(10 + i).padStart(2, "0")} ${String(20 + i).padStart(2, "0")} ${String(30 + i).padStart(2, "0")} ${String(40 + i).padStart(2, "0")}`;
    const slug = NAMES[i].toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "");

    const company = await prisma.company.create({
      data: {
        name: NAMES[i],
        website: `https://www.${slug}.fr`,
        sector: SECTORS[i % SECTORS.length],
        size: ["1-9", "10-49", "50-99", "100-199"][i % 4],
        city,
        postalCode,
        department,
        address: `${10 + i} rue de la République, ${postalCode} ${city}`,
        score: 100 - ((i * 7) % 60),
        siren: String(800000000 + i * 1234567).slice(0, 9),
        revenue: 250000 + i * 180000,
        revenueYear: "2025",
        productCount: 80 + i * 37,
        avgPrice: 25 + (i % 9) * 18,
        monthlyVisits: 1500 + i * 900,
        linkedin: `https://www.linkedin.com/company/${slug}`,
        instagram: i % 3 === 0 ? `https://www.instagram.com/${slug}` : null,
        notes: i % 4 === 0 ? `Notes : boutique ${SECTORS[i % SECTORS.length].toLowerCase()} repérée via salon.` : null,
        tags: i % 3 === 0 ? ["salon-2026"] : i % 5 === 0 ? ["prioritaire", "shopify-plus"] : [],
        relevance: RELEVANCE[i % RELEVANCE.length],
        cms: CMS[i % CMS.length],
        status,
        firstContactDate: status === "TO_CONTACT" ? null : day(-20 + (i % 10)),
        assignedToId: owner?.id ?? null,
        contacts: {
          create: [
            {
              name: `${first} ${last}`,
              role: "Gérant",
              email: `${first.toLowerCase()}@${slug}.fr`,
              phone,
              phone2: i % 7 === 0 ? `06 ${String(50 + i).padStart(2, "0")} 60 70 80` : null,
              isPrimary: true,
              isDecisionMaker: i % 2 === 0,
              linkedin: i % 5 === 0 ? `https://www.linkedin.com/in/${first.toLowerCase()}-${last.toLowerCase()}` : null,
            },
            ...(i % 3 === 0
              ? [
                  {
                    name: `${FIRST[(i + 4) % FIRST.length]} ${LAST[(i + 5) % LAST.length]}`,
                    role: "Responsable e-commerce",
                    email: `ecom@${slug}.fr`,
                    phone: `07 ${String(11 + i).padStart(2, "0")} 22 33 44`,
                    linkedin: `https://www.linkedin.com/in/ecom-${slug}`,
                  },
                ]
              : []),
            ...(i % 4 === 0 ? [{ name: `Assistant ${last}`, role: "Assistant", email: `contact@${slug}.fr`, phone: null }] : []),
          ],
        },
        statusChanges: { create: [{ status, createdAt: day(-(i % 6)) }] },
      },
      include: { contacts: true },
    });

    const contactId = company.contacts[0].id;
    const ownerId = owner?.id ?? balthazar.id;

    if (i % 2 === 0) {
      await prisma.calendarEntry.create({
        data: { companyId: company.id, contactId, ownerId, type: "CALL", date: day(i % 6 === 0 ? -1 : 0, 9), volet: "SALES" },
      });
    }
    if (i % 3 === 0) {
      await prisma.calendarEntry.create({
        data: { companyId: company.id, contactId, ownerId, type: "EMAIL", date: day(i % 2), volet: "SALES", followUpNumber: i % 2 },
      });
    }
    if (i % 5 === 0) {
      await prisma.calendarEntry.create({
        data: { companyId: company.id, contactId, ownerId, type: "LINKEDIN", date: day(1), volet: "SALES" },
      });
    }
    if (status === "DEMO_SCHEDULED") {
      await prisma.calendarEntry.create({
        data: { companyId: company.id, contactId, ownerId, type: "DEMO", date: day(2, 14, 30), volet: "SALES" },
      });
    }
    if (i % 4 === 1) {
      await prisma.calendarEntry.create({
        data: { companyId: company.id, contactId, ownerId, type: "CALL", date: day(-3), status: "DONE", completedAt: day(-3, 10) },
      });
      await prisma.interaction.create({
        data: { companyId: company.id, contactId, type: "CALL", content: "Premier appel : intéressé, rappeler la semaine prochaine.", authorName: "Balthazar", date: day(-3, 10) },
      });
    }
  }

  await prisma.emailTemplate.createMany({
    data: [
      { name: "Premier contact", channel: "EMAIL", volet: "SALES", subject: "[Entreprise] × Parcel", body: "Bonjour [Prénom],\n\nJ'ai découvert [Entreprise] ([Ville]) et ses [Nombre de produits] produits : Parcel pourrait vous aider à convertir davantage vos visiteurs.\n\nVoici mon agenda : [Lien Calendly]\n\n[Signature]" },
      { name: "Relance", channel: "EMAIL", volet: "SALES", subject: "Re: {{entreprise}} × Parcel", body: "Bonjour {{prenom}},\n\nJe me permets de revenir vers vous au sujet de Parcel.\n\nBalthazar" },
      { name: "Premier contact", channel: "LINKEDIN", volet: "SALES", subject: "", body: "Bonjour {{prenom}}, j'accompagne des boutiques comme {{entreprise}} : ravi d'échanger !" },
      { name: "Demande de connexion", channel: "LINKEDIN", volet: "SALES", subject: "", body: "Bonjour [Prénom], je travaille avec des boutiques [Secteur] comme [Entreprise] : ravi de vous compter dans mon réseau." },
      { name: "Premier contact", channel: "CALL", volet: "SALES", subject: "", body: "Bonjour, Balthazar de Parcel. Je souhaiterais parler à {{nom}}.\n\nOn a créé un vendeur IA pour les boutiques en ligne comme {{entreprise}}…" },
    ],
  });

  await prisma.goal.createMany({
    data: [
      { period: "WEEK", metric: "CALLS_DONE", target: 30, volet: "SALES" },
      { period: "WEEK", metric: "EMAILS_SENT", target: 40, volet: "SALES" },
      { period: "WEEK", metric: "STATUS:DEMO_SCHEDULED", target: 5, volet: "SALES" },
    ],
  });

  await prisma.productObjective.createMany({
    data: [
      { name: "Lancer le widget v2", volet: "TECH", priority: "URGENT", dueDate: day(10) },
      { name: "Mettre à jour les CGV", volet: "ADMIN", priority: "IMPORTANT", dueDate: day(20) },
    ],
  });

  await prisma.productTask.create({
    data: {
      title: "Corriger l'affichage mobile du widget",
      status: "IN_PROGRESS",
      priority: "URGENT",
      category: "PARCEL",
      dueDate: day(3),
      assignees: { connect: [{ id: vianney.id }] },
      checklist: { create: [{ text: "Reproduire le bug", done: true, order: 0 }, { text: "Corriger le CSS", order: 1 }] },
    },
  });
  await prisma.adminTask.create({ data: { category: "CRM", title: "Nettoyer les doublons", priority: "NORMAL", ownerId: balthazar.id } });
  await prisma.assignedTask.create({ data: { title: "Qualifier 10 prospects mode", volet: "SALES", ownerId: alexis.id } });
  await prisma.crmSuggestion.create({ data: { content: "Pouvoir filtrer par CMS", authorName: "Vianney" } });
  await prisma.savedView.create({ data: { name: "Paris Shopify", query: "city=PARIS" } });

  const counts = await Promise.all([prisma.company.count(), prisma.calendarEntry.count(), prisma.contact.count()]);
  console.log(`Seed OK : ${counts[0]} entreprises, ${counts[1]} tâches, ${counts[2]} contacts. Comptes : balthazar / vianney / alexis — mot de passe test1234`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
