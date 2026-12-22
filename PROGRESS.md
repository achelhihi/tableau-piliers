# Point d'avancement : Tableau des piliers

**Date :** 22 décembre 2026. **Version :** 2.0.0. **En ligne :** https://achelhihi.github.io/tableau-piliers/

Règle : rien n'est marqué « testé » sans l'avoir été.

## Ce que fait la V2

- **Aujourd'hui** : sept piliers, sous-catégories repliables, cinq prières séparées, durée de sommeil calculée, priorité de la semaine.
- **Progression** : réussite et renseignement séparés, 7 / 30 / 90 jours, semaine, mois, comparaison à la période d'avant, comparaison des piliers, vue par pilier, détail par indicateur, observations.
- **Dimanche** : bilan automatique, réflexion, Tazkiya sans score, critère de régularité, décision, priorité, bilans précédents.
- **Réglages** : indicateurs et sous-catégories modifiables, export, import, copies de sécurité, heure de journée, critère, thème, taille du texte, réinitialisation.

## Règles de calcul

- Renseignement = saisies faites ÷ attendues. Réussite = objectifs atteints ÷ saisies évaluées. Un jour vide n'est jamais un échec.
- La journée en cours n'entre dans le renseignement qu'une fois finie.
- Pause et archivage sont exclus de tout.
- Hebdomadaire ou mensuel : une seule évaluation par période terminée. Les nombres s'additionnent, un seul Oui suffit.
- Régularité : 5 jours réussis sur 7 pendant 3 semaines. Une semaine où les jours vides empêchent de conclure est ignorée.
- Changer le type d'un indicateur qui a des saisies archive l'ancien et en crée un nouveau.

## Données

- Format 2. Une base ou un fichier au format 1 est converti automatiquement, après une copie « avant mise à jour ».
- La conversion est dans `js/catalog.js` (`migrateV1`), les calculs dans `js/stats.js`.

## Testé le 22 décembre 2026

- 46 tests automatiques (`node --test tests/`).
- Dans le navigateur du PC, en format iPhone et PC : mise à jour réelle 0.2.2 → 2.0.0 avec 259 saisies conservées, saisie, gestion des indicateurs, graphiques, bilan, export, import V1 et V2, restauration, réinitialisation, hors ligne.

## Pas encore testé

- Sur un vrai iPhone : installation, sélecteur d'heure, export vers Fichiers, mode avion, mise à jour.

## Publier une version

Augmenter `APP_VERSION` (`js/model.js`) et `VERSION` (`sw.js`), ajouter tout nouveau fichier à la liste de `sw.js`, lancer les tests, committer, `git push`.
