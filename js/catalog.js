// =============================================================
// catalog.js — Sous-catégories, catalogue d'indicateurs et migration V1 → V2.
// Logique pure (sans navigateur) : testable avec Node.
// =============================================================
import { SCHEMA_VERSION, DEFAULT_SETTINGS, PILLAR_IDS, newId, seedIndicators, currentState, changeState } from './model.js';

// Identifiant stable, pilier déduit du préfixe, nom modifiable par l'utilisateur.
const CATEGORIES = [
  ['din.prieres', 'Prières obligatoires'],
  ['din.coran', 'Coran'],
  ['din.savoir', 'Apprentissage religieux'],
  ['din.adhkar', 'Adhkar et adoration'],
  ['nafs.sommeil', 'Sommeil'],
  ['nafs.nutrition', 'Nutrition'],
  ['nafs.activite', 'Activité physique'],
  ['nafs.hygiene', 'Hygiène et soins'],
  ['nafs.etat', 'État physique'],
  ['aql.lecture', 'Lecture'],
  ['aql.apprentissage', 'Apprentissage'],
  ['aql.competences', 'Compétences'],
  ['aql.production', 'Production intellectuelle'],
  ['nasl.famille', 'Famille'],
  ['nasl.relations', 'Relations'],
  ['nasl.foyer', 'Couple et futur foyer'],
  ['mal.revenus', 'Revenus'],
  ['mal.depenses', 'Dépenses'],
  ['mal.epargne', 'Épargne'],
  ['mal.gestion', 'Gestion financière'],
  ['tazkiya.maitrise', 'Maîtrise de soi'],
  ['tazkiya.comportement', 'Comportement'],
  ['tazkiya.discipline', 'Discipline'],
  ['tazkiya.caractere', 'Caractère'],
  ['mission.aide', 'Aide aux autres'],
  ['mission.contribution', 'Contribution'],
  ['mission.construction', 'Construction personnelle'],
];

export function defaultCategories() {
  return CATEGORIES.map(([id, name], order) => ({ id, pillar: id.split('.')[0], name, order }));
}

// Rangement des indicateurs de la V1. replaced = remplacé par des indicateurs plus précis.
const V1_PLACES = {
  "Fajr à l'heure": { category: 'din.prieres' },
  'Dhuhr à la mosquée': { category: 'din.prieres' },
  "Prières à l'heure (sur 5)": { category: 'din.prieres', replaced: true },
  'Prières à la mosquée': { category: 'din.prieres' },
  'Coran lu (pages)': { category: 'din.coran', name: 'Coran lu', unit: 'pages' },
  "Leçon d'arabe": { category: 'din.savoir' },
  'Invocations du matin et du soir': { category: 'din.adhkar', replaced: true },
  'Heure de lever': { category: 'nafs.sommeil', role: 'wake' },
  'Heure de coucher': { category: 'nafs.sommeil', role: 'bedtime' },
  Sieste: { category: 'nafs.sommeil' },
  'Lumière du jour': { category: 'nafs.sommeil' },
  Humeur: { category: 'nafs.etat' },
  'Marche (minutes)': { category: 'nafs.activite', name: 'Marche', unit: 'min' },
  'Sport (minutes)': { category: 'nafs.activite', name: 'Sport', unit: 'min' },
  'Repas sains': { category: 'nafs.nutrition' },
  'Fast-food': { category: 'nafs.nutrition' },
  'Pages lues': { category: 'aql.lecture', unit: 'pages' },
  "Temps d'apprentissage (minutes)": { category: 'aql.apprentissage', name: "Temps d'apprentissage", unit: 'min' },
  'Fajr avec mon allié': { category: 'nasl.relations' },
  'Vrai échange avec ma mère': { category: 'nasl.famille' },
  'Dépenses (€)': { category: 'mal.depenses', name: 'Dépenses du jour', unit: '€' },
  'Temps sur un projet (minutes)': { category: 'mal.revenus', name: 'Temps sur un projet rémunérateur', unit: 'min' },
  'TikTok (minutes)': { category: 'tazkiya.maitrise', name: 'TikTok', unit: 'min' },
  'Jeux vidéo (minutes)': { category: 'tazkiya.maitrise', name: 'Jeux vidéo', unit: 'min' },
  Malbouffe: { category: 'tazkiya.maitrise' },
  'Téléphone hors de la chambre': { category: 'tazkiya.discipline' },
  'Une bonne action': { category: 'mission.aide' },
};

// Ajouts de la V2 : [sous-catégorie, nom, type, fréquence, unité].
// Tous en observation : fixer un objectif reste une décision manuelle.
// Seules les cinq prières sont actives d'emblée.
const V2_PRAYERS = ['Fajr', 'Dhuhr', 'Asr', 'Maghrib', 'Isha'];
const V2_ADDITIONS = [
  ['din.coran', 'Coran mémorisé', 'number', 'daily', 'versets'],
  ['din.coran', 'Coran révisé', 'number', 'daily', 'pages'],
  ['din.savoir', 'Tawhid et croyance', 'number', 'weekly', 'min'],
  ['din.savoir', 'Exégèse du Coran', 'number', 'weekly', 'min'],
  ['din.savoir', 'Étude de la Sunna', 'number', 'weekly', 'min'],
  ['din.savoir', 'Jurisprudence', 'number', 'weekly', 'min'],
  ['din.adhkar', 'Adhkar du matin', 'bool', 'daily'],
  ['din.adhkar', 'Adhkar du soir', 'bool', 'daily'],
  ['nafs.sommeil', 'Qualité du sommeil', 'scale', 'daily'],
  ['nafs.nutrition', "Qualité de l'alimentation", 'scale', 'daily'],
  ['nafs.nutrition', 'Objectif alimentaire respecté', 'bool', 'daily'],
  ['nafs.nutrition', 'Eau', 'number', 'daily', 'verres'],
  ['nafs.nutrition', 'Protéines', 'number', 'daily', 'g'],
  ['nafs.activite', 'Musculation', 'number', 'weekly', 'min'],
  ['nafs.activite', 'Cardio', 'number', 'weekly', 'min'],
  ['nafs.activite', 'Mobilité et souplesse', 'number', 'weekly', 'min'],
  ['nafs.hygiene', 'Hygiène quotidienne', 'bool', 'daily'],
  ['nafs.hygiene', 'Brossage des dents', 'number', 'daily', 'fois'],
  ['nafs.hygiene', 'Soins personnels', 'bool', 'weekly'],
  ['nafs.etat', 'Énergie ressentie', 'scale', 'daily'],
  ['nafs.etat', 'Poids', 'number', 'weekly', 'kg'],
  ['nafs.etat', 'État physique général', 'scale', 'weekly'],
  ['aql.lecture', 'Temps de lecture', 'number', 'daily', 'min'],
  ['aql.apprentissage', 'Études ou formation', 'number', 'daily', 'min'],
  ['aql.apprentissage', 'Langue étrangère', 'number', 'daily', 'min'],
  ['aql.competences', 'Programmation', 'number', 'daily', 'min'],
  ['aql.competences', 'Exercice mis en pratique', 'bool', 'daily'],
  ['aql.production', 'Écriture', 'number', 'daily', 'min'],
  ['aql.production', 'Travail concret terminé', 'bool', 'weekly'],
  ['nasl.famille', 'Temps en famille', 'number', 'daily', 'min'],
  ['nasl.famille', 'Nouvelles des parents', 'bool', 'daily'],
  ['nasl.famille', 'Aide à la famille', 'bool', 'daily'],
  ['nasl.relations', "Nouvelles d'un ami", 'bool', 'weekly'],
  ['nasl.foyer', 'Préparation au futur foyer', 'bool', 'monthly'],
  ['mal.revenus', 'Revenus perçus', 'number', 'monthly', '€'],
  ['mal.revenus', 'Développement professionnel', 'number', 'weekly', 'min'],
  ['mal.depenses', 'Dépenses essentielles', 'number', 'monthly', '€'],
  ['mal.depenses', 'Dépenses évitables', 'number', 'weekly', '€'],
  ['mal.epargne', 'Montant épargné', 'number', 'monthly', '€'],
  ['mal.gestion', 'Budget mis à jour', 'bool', 'weekly'],
  ['mal.gestion', 'Démarche administrative faite', 'bool', 'weekly'],
  ['mal.gestion', 'Dettes remboursées', 'number', 'monthly', '€'],
  ['tazkiya.maitrise', 'Tentation repoussée', 'bool', 'daily'],
  ['tazkiya.comportement', 'Engagement tenu', 'bool', 'daily'],
  ['tazkiya.discipline', 'Tâche importante faite sans la repousser', 'bool', 'daily'],
  ['tazkiya.caractere', 'Geste de bienveillance', 'bool', 'weekly'],
  ['mission.aide', "Soutien apporté à quelqu'un", 'bool', 'weekly'],
  ['mission.contribution', 'Temps sur un projet utile', 'number', 'weekly', 'min'],
  ['mission.contribution', 'Ressource créée ou partagée', 'bool', 'monthly'],
  ['mission.construction', 'Avancement de mon projet important', 'number', 'daily', 'min'],
  ['mission.construction', 'Action vers ma vision à long terme', 'bool', 'weekly'],
];

// Données V1 → V2. Rend de NOUVELLES données ; aucune saisie, aucun bilan ni identifiant n'est modifié.
export function migrateV1(data, today, nowIso = new Date().toISOString()) {
  const used = new Set(data.entries.map(e => e.indicatorId));
  const existing = data.indicators.map(ind => {
    const place = V1_PLACES[ind.name];
    const out = { ...ind, category: null, frequency: 'daily' };
    if (!place || !place.category.startsWith(ind.pillar + '.')) return out;
    out.category = place.category;
    if (place.name) out.name = place.name;
    if (place.unit && ind.type === 'number') out.unit = place.unit;
    if (place.role && ind.type === 'time') out.role = place.role;
    const lastFrom = ind.states[ind.states.length - 1].from;
    if (place.replaced && !used.has(ind.id) && currentState(ind) === 'paused' && today >= lastFrom) {
      out.states = changeState(ind.states, 'archived', today);
    }
    return out;
  });
  const make = (category, name, type, frequency, unit, state) => ({
    id: newId(), pillar: category.split('.')[0], category, name, type, frequency,
    ...(unit ? { unit } : {}),
    objective: null, createdAt: nowIso, states: [{ state, from: today, to: null }],
  });
  const prayers = V2_PRAYERS.map(n => make('din.prieres', n, 'bool', 'daily', null, 'active'));
  const additions = V2_ADDITIONS.map(([c, n, t, f, u]) => make(c, n, t, f, u, 'paused'));
  return {
    ...data,
    categories: defaultCategories(),
    indicators: [...prayers, ...existing, ...additions].map((ind, order) => ({ ...ind, order })),
    settings: { ...DEFAULT_SETTINGS, ...data.settings },
  };
}

export function migrate(data, fromVersion, today) {
  return fromVersion < SCHEMA_VERSION ? migrateV1(data, today) : data;
}

// Premier lancement : même chemin que la migration, donc mêmes données de départ pour tous.
export function freshData(today) {
  return migrateV1({ indicators: seedIndicators(today), entries: [], sundays: [], settings: {} }, today);
}

export function validateCategory(c) {
  if (!c || typeof c !== 'object' || typeof c.id !== 'string' || !c.id) return 'Sous-catégorie mal formée.';
  if (!PILLAR_IDS.includes(c.pillar)) return `Sous-catégorie avec un pilier inconnu : ${c.pillar}.`;
  if (typeof c.name !== 'string' || !c.name.trim()) return 'Sous-catégorie sans nom.';
  return null;
}
