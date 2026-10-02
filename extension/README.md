# Extension Chrome « Parcel CRM — LinkedIn »

Ajoute en un clic le profil LinkedIn ouvert au CRM : nom, poste, entreprise actuelle (rattachée à la fiche existante, ou nouvelle fiche à classer dans Tri).

## Installation (mode développeur)

1. Chrome › `chrome://extensions` › activer le **mode développeur** (en haut à droite).
2. **Charger l'extension non empaquetée** › choisir ce dossier `extension/`.
3. Cliquer sur l'icône de l'extension › coller l'adresse du CRM et sa clé (CRM › Gestion › Extension LinkedIn) › « Enregistrer et tester ».

## Ce que fait l'extension (et ce qu'elle ne fait pas)

- Elle lit uniquement la page de profil affichée, au moment du clic sur « Ajouter au CRM ».
- Elle ne visite aucun profil, n'envoie aucun message et n'appelle pas les API de LinkedIn.
- Elle parle au CRM avec une clé personnelle (révocable dans Gestion) via `/api/extension/*`.

Après une mise à jour du dossier, cliquer sur ↻ dans `chrome://extensions`.
