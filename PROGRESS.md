# Point d'avancement — Tableau des piliers

**Date :** 21 décembre 2026 (fin de journée)
**Version en ligne :** 0.2.2 — https://achelhihi.github.io/tableau-piliers/
**Référence :** le cahier des charges final validé (V1).
**Tests automatiques :** 24 / 24 réussis (`node --test tests/`).

Règle suivie : une fonctionnalité n'est marquée « fonctionne » que si elle a été testée.

---

## 1. Ce qui fonctionne (testé)

### Testé dans le navigateur, sur PC (serveur local, format téléphone)
- Les 7 piliers sont toujours visibles ; ceux sans indicateur actif sont grisés « en attente » ('Aql, Nasl, Māl, Mission).
- Les 7 indicateurs actifs de janvier : Fajr à l'heure, Dhuhr à la mosquée, Heure de lever, Sieste, Humeur, Heure de coucher, Téléphone hors de la chambre.
- Saisie en un appui (Oui/Non, échelle 1–5, heure avec « Maintenant »), deuxième appui = effacer.
- Badges ✔︎ réussi / ✘ manqué calculés selon l'objectif ; « Observation » pour les indicateurs sans objectif.
- Enregistrement automatique ; les données restent après rechargement.
- Navigation entre les jours, impossible d'aller dans le futur, bouton « Revenir à aujourd'hui ».
- Export d'un fichier `tableau-piliers-AAAA-MM-JJ.json` ; date de dernière sauvegarde mise à jour.
- Import : fichier illisible ou incohérent refusé sans rien modifier ; résumé fichier / appareil avant confirmation ; alerte si le fichier est plus ancien ; annulation possible.
- Copie de sécurité automatique avant import et avant restauration ; restauration, puis annulation de la restauration ; 3 copies maximum.
- Hors ligne : application rouverte, saisie et rechargée avec le serveur arrêté.
- Mise à jour : bandeau « Nouvelle version prête. Recharger. », passage 0.2.0 → 0.2.1, données intactes.

### Testé par les tests automatiques
- Journée qui change à 4 h ; heures après minuit comptées après 23:59.
- Objectifs et opérateurs par type ; validation des valeurs.
- Historique des états (actif / en pause / archivé) : pause, réactivation, changements le même jour, chevauchements refusés.
- Aller-retour export → import identique ; fichiers invalides refusés.
- Version du service worker = version de l'application ; tous les fichiers mis en cache existent ; aucune adresse externe dans le code.

### Testé sur la version en ligne (GitHub Pages)
- L'application s'ouvre en version 0.2.2, la saisie s'enregistre.
- Tous les fichiers sont servis en HTTPS.
- 27 indicateurs fournis, dont 20 en pause.

---

## 2. Ce qui n'est pas encore vérifié

- **iPhone : rien n'a encore été testé.** Installation depuis Safari, hors ligne, export via « Enregistrer dans Fichiers » : en attente du test de l'utilisateur.
- **Hors ligne sur la version en ligne** : non vérifié. Le navigateur intégré utilisé pour les tests refuse le service worker sur un site extérieur (il fonctionnait en local avec le même code).
- **PC Windows en conditions réelles** (Edge ou Chrome, sur l'adresse en ligne) : non testé.
- **Champs de type « nombre »** : pas testés à l'écran (aucun indicateur de ce type n'est actif en janvier).
- **Copie de sécurité « avant mise à jour »** prévue au cahier des charges : pas encore faite (inutile tant que le format des données ne change pas, mais à faire avant toute migration).

---

## 3. Ce qui reste à faire

### Tout de suite (utilisateur)
Test sur iPhone, depuis Safari :
1. Ouvrir l'adresse → Partager → Sur l'écran d'accueil → Ajouter.
2. Ouvrir « Piliers » depuis l'écran d'accueil, renseigner 2 ou 3 indicateurs.
3. Fermer, passer en mode avion, rouvrir : les saisies doivent être là.
4. En mode avion : Réglages ⚙︎ → Exporter mes données → Enregistrer dans Fichiers.
5. Signaler « OK » ou ce qui bloque (capture d'écran si besoin).

Toujours saisir depuis l'icône de l'écran d'accueil : sur iPhone, ses données sont séparées de celles de Safari.

### Étape 3 (développement, pas commencée)
- **Gestion des indicateurs** dans les Réglages : ajouter, modifier (type verrouillé dès qu'il existe des données), objectif, mettre en pause, réactiver, archiver, supprimer (directe sans données, sinon archivage), avertissement au-delà de 8 actifs.
- **Écran Progression** : grille des 7 derniers jours (✔︎ ✘ · —), taux sur 4 semaines (réussis ÷ jours suivis), courbes des indicateurs d'observation, reprises.
- **Écran Dimanche** : bilan automatique de la semaine, champs « ce qui a aidé » / « ce qui a cassé », phase décidée par l'utilisateur, rappel de sauvegarde en orange au-delà de 7 jours.
- **Critère de phase** (§ 2.7) : évaluation semaine par semaine, semaines complètes uniquement, 5 jours sur 7, 3 dernières semaines complètes validées ; message « non évaluable » s'il n'y a aucun indicateur de réussite actif.
- Nouveau module `js/stats.js` avec tests unitaires (recettes 5–7, 19–22, 28, 29).
- Réglages : heure de changement de journée et paramètres du critère.

### Étape 4 (fin)
- Copie de sécurité « avant mise à jour » lors d'une migration de données.
- Recette complète (tests 1 à 29) sur iPhone et sur PC Windows.

---

## 4. Pour reprendre

- Code : ce dossier, et le dépôt GitHub public `tableau-piliers` (branche `main`).
- Serveur local : `node tools/serve.mjs` → http://localhost:8765/
- Tests : `node --test tests/`
- Publier une nouvelle version : augmenter `APP_VERSION` dans `js/model.js` **et** `VERSION` dans `sw.js`, lancer les tests, committer, `git push`. GitHub Pages republie en 1 à 2 minutes.
- Le dossier `cerveau` et le fichier de migration ne sont **pas** dans ce dépôt (privés, non publiés).
