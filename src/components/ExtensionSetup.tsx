import { ExtensionKeyPanel } from "@/components/ExtensionKeyPanel";

/** Installation de l'extension LinkedIn et clé personnelle : Gestion (administrateurs) et page /extension (tout le monde). */
export function ExtensionSetup({ crmUrl, active }: { crmUrl: string; active: { createdAt: string } | null }) {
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
    </section>
  );
}
