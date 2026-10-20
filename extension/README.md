# Extension Chrome « Parcel CRM — LinkedIn »

- **Profil** : ajoute en un clic le profil LinkedIn ouvert au CRM (nom, poste, entreprise actuelle rattachée à la fiche existante, ou nouvelle fiche à classer dans Tri).
- **Changement de poste** : sur un profil déjà dans le CRM, signale un changement d'entreprise (la personne suit sa nouvelle entreprise, l'ancienne fiche arrête de la prospecter et le contact suivant prend le relais) ou un nouveau poste.
- **Relation proche** : sur un profil, « Ajouter à mes relations » crée une fiche personne dans l'onglet Relations du CRM (nom, poste, entreprise en texte, LinkedIn), sans prospecter son entreprise ; visible de toi seul, jamais en double.
- **Page entreprise** : bouton « Importer les décideurs » sur l'onglet *Personnes* — les personnes affichées sont listées, les décideurs cochés d'office, et ajoutées en une fois (jamais de doublon).

## Installation (mode développeur)

1. Chrome › `chrome://extensions` › activer le **mode développeur** (en haut à droite).
2. **Charger l'extension non empaquetée** › choisir ce dossier `extension/`.
3. Cliquer sur l'icône de l'extension › coller l'adresse du CRM et sa clé (CRM › Gestion › Extension LinkedIn) › « Enregistrer et tester ».

## Ce que fait l'extension (et ce qu'elle ne fait pas)

- Elle lit uniquement la page affichée (profil ou onglet Personnes), au moment du clic.
- Elle ne visite aucun profil, n'envoie aucun message et n'appelle pas les API de LinkedIn.
- Elle parle au CRM avec une clé personnelle (révocable dans Gestion) via `/api/extension/*`.

Après une mise à jour du dossier, cliquer sur ↻ dans `chrome://extensions`.
