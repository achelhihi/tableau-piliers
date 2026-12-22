# Tableau des piliers

Application web de suivi quotidien, organisée autour de 7 piliers.
Installable sur iPhone (Safari → Partager → Sur l'écran d'accueil) et utilisable sur PC.

- **Données locales** : tout est stocké dans le navigateur de l'appareil (IndexedDB). Rien n'est envoyé à un serveur.
- **Non chiffré** : les données et les exports ne sont pas chiffrés par l'application.
- **Hors ligne** : fonctionne sans connexion après la première ouverture.
- **Sauvegarde** : export / import d'un fichier JSON, copies de sécurité automatiques avant import, restauration, mise à jour des données, suppression ou réinitialisation.

## Développement

Aucune dépendance. HTML, CSS et JavaScript simples.

```
node tools/serve.mjs      # serveur local : http://localhost:8765/
node --test tests/        # tests automatiques
```

À chaque publication, la version doit être augmentée dans `js/model.js` (`APP_VERSION`) **et** dans `sw.js` (`VERSION`). Un test vérifie qu'elles sont identiques.
