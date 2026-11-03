import { ExtensionKeyPanel } from "@/components/ExtensionKeyPanel";

/**
 * Installation de l'extension LinkedIn et clé personnelle : Gestion (administrateurs) et page /extension (tout le monde).
 * `admin` : la même clé branche aussi un GPT personnalisé sur le CRM (routes /api/gpt/*, réservées aux administrateurs).
 */
export function ExtensionSetup({ crmUrl, active, admin = false }: { crmUrl: string; active: { createdAt: string } | null; admin?: boolean }) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5 flex flex-col gap-4 max-w-3xl">
      <div>
        <h2 className="font-medium text-lg">Extension Chrome : ajouter un contact depuis LinkedIn</h2>
        <p className="text-sm text-slate-600 mt-1">
          Sur un profil LinkedIn, le bouton « Ajouter au CRM » reprend le nom, le poste et l&apos;entreprise affichés, te propose l&apos;entreprise du CRM
          qui correspond (ou en crée une, à classer dans Tri) et ajoute le contact en un clic. Un profil déjà dans le CRM est signalé, jamais recréé.
          « Ajouter à mes relations » en fait plutôt une relation proche (onglet Relations) : une fiche pour la personne, sans prospecter son entreprise.
        </p>
      </div>
      <ol className="list-decimal pl-5 text-sm text-slate-700 flex flex-col gap-1">
        <li>
          Récupère le dossier <code>extension</code> (envoyé par un administrateur, ou dépôt GitHub du CRM) et range-le à un endroit où il restera. Dans
          Chrome, ouvre <code>chrome://extensions</code>, active le <strong>mode développeur</strong>, puis « Charger l&apos;extension non empaquetée » et
          choisis ce dossier.
        </li>
        <li>Clique sur l&apos;icône de l&apos;extension : colle l&apos;adresse du CRM et ta clé ci-dessous, puis « Enregistrer et tester ».</li>
        <li>Ouvre un profil LinkedIn (actualise la page si elle était déjà ouverte) : le bouton « Ajouter au CRM » apparaît en bas à droite.</li>
      </ol>
      <p className="text-xs text-slate-500">
        L&apos;extension ne lit que la page que tu as ouverte, seulement quand tu cliques : pas de parcours automatique de profils, pas d&apos;envoi de
        messages. C&apos;est ce qui limite le risque côté LinkedIn.
      </p>
      <ExtensionKeyPanel crmUrl={crmUrl} active={active} />
      {admin && (
        <div className="border-t border-slate-200 pt-4 flex flex-col gap-2">
          <h3 className="font-medium">ChatGPT : interroger le CRM</h3>
          <p className="text-sm text-slate-600">
            La même clé branche un GPT personnalisé sur le CRM, en lecture seule : chercher des entreprises, lire une fiche, tes actions prévues, la vue
            Marché. Les questions et les données lues passent par OpenAI.
          </p>
          <ol className="list-decimal pl-5 text-sm text-slate-700 flex flex-col gap-1">
            <li>Dans ChatGPT (abonnement payant) : « GPT » › « Créer », onglet « Configurer ». Nomme-le par exemple « Parcel CRM ».</li>
            <li>
              « Créer une action » › « Importer depuis une URL » : colle <code className="select-all break-all">{crmUrl}/api/gpt/openapi</code>
            </li>
            <li>Authentification : « Clé API », type « Bearer », colle ta clé (celle ci-dessus).</li>
            <li>
              Instructions du GPT, par exemple : « Réponds en français à partir du CRM Parcel. Cherche l&apos;entreprise avant d&apos;ouvrir sa fiche et
              donne le lien de la fiche. »
            </li>
            <li>Partage : garde-le sur « Moi uniquement ». Toute personne qui utilise le GPT lirait le CRM avec ta clé.</li>
          </ol>
          <p className="text-xs text-slate-500">Créer une nouvelle clé remplace l&apos;ancienne : recolle-la dans l&apos;extension et dans le GPT.</p>
        </div>
      )}
    </section>
  );
}
