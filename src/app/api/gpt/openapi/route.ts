import { crmPublicUrl } from "@/lib/extensionAuth";
import { PERIODS } from "@/lib/marketShared";
import { pipelineStatusLabels } from "@/lib/labels";

export const dynamic = "force-dynamic";

const str = (description: string, extra: object = {}) => ({ type: "string", description, ...extra });
const query = (name: string, description: string, extra: object = {}) => ({ name, in: "query", required: false, schema: str(description, extra) });
const ok = (description: string) => ({ "200": { description, content: { "application/json": { schema: { type: "object" } } } } });

/** Schéma OpenAPI des routes /api/gpt/* : à importer dans un GPT personnalisé (Actions › Importer depuis une URL). Public : il ne contient aucune donnée. */
export async function GET() {
  return Response.json({
    openapi: "3.1.0",
    info: { title: "Parcel CRM", version: "1.0", description: "Lecture du CRM de prospection Parcel : entreprises, fiches, tâches et vue marché." },
    servers: [{ url: await crmPublicUrl() }],
    paths: {
      "/api/gpt/companies": {
        get: {
          operationId: "searchCompanies",
          summary: "Chercher des entreprises du CRM",
          description: "Liste filtrée (50 au plus) avec le total. Pour une question sur une entreprise précise, chercher son nom puis ouvrir sa fiche.",
          parameters: [
            query("q", "Texte cherché dans le nom, la raison sociale, le site, la ville ou les étiquettes"),
            query("sector", "Secteur (contient, ex. « Beauté »)"),
            query("status", "PROSPECT (avant la démo) ou un statut précis", { enum: ["PROSPECT", ...Object.keys(pipelineStatusLabels)] }),
            query("tier", "Tier de l'entreprise", { enum: ["T1", "T2", "T3"] }),
            query("owner", "Prénom du commercial responsable"),
            { name: "limit", in: "query", required: false, schema: { type: "integer", minimum: 1, maximum: 50 } },
          ],
          responses: ok("total et entreprises"),
        },
      },
      "/api/gpt/companies/{id}": {
        get: {
          operationId: "getCompany",
          summary: "Fiche complète d'une entreprise",
          description: "Infos, contacts, 25 derniers échanges (mails, appels, notes), actions prévues et historique des statuts.",
          parameters: [{ name: "id", in: "path", required: true, schema: str("id renvoyé par searchCompanies") }],
          responses: ok("fiche"),
        },
      },
      "/api/gpt/tasks": {
        get: {
          operationId: "myTasks",
          summary: "Mes actions prévues",
          description: "Appels, mails, relances et démos prévus pour la personne de la clé, en retard compris.",
          parameters: [{ name: "days", in: "query", required: false, schema: { type: "integer", minimum: 0, maximum: 30, description: "0 : jusqu'à aujourd'hui ; 7 : la semaine à venir" } }],
          responses: ok("tâches"),
        },
      },
      "/api/gpt/market": {
        get: {
          operationId: "marketOverview",
          summary: "Avancement de la prospection (vue Marché)",
          description: "Couverture du marché, entonnoir, résultats des appels et messages, refus, chiffres par secteur, tier et CMS, par commercial, et ce qu'il faut retenir. Comparé à la période précédente.",
          parameters: [
            query("period", PERIODS.map((p) => `${p.key} : ${p.label}`).join(", "), { enum: PERIODS.map((p) => p.key) }),
            query("sector", "Limiter à un secteur (nom exact)"),
            query("tier", "Limiter à un tier", { enum: ["T1", "T2", "T3"] }),
          ],
          responses: ok("vue marché"),
        },
      },
    },
    components: { schemas: {}, securitySchemes: { key: { type: "http", scheme: "bearer" } } },
    security: [{ key: [] }],
  });
}
