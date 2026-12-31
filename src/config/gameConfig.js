// `frame` lists the [longitude, latitude] points that must fit on screen when a continent opens.
export const REGIONS = [
  { id: 'world', label: 'World' },
  { id: 'africa', label: 'Africa', frame: [[-18, 15], [52, 12], [10, 37.5], [32, 31.5], [20, -35], [50, -25]] },
  { id: 'asia', label: 'Asia', frame: [[26, 39], [35, 30], [44, 12], [60, 55], [100, 52], [145, 44], [141, -9], [96, 5], [110, -8.5]] },
  { id: 'europe', label: 'Europe', frame: [[-24, 65], [-10, 37], [-10, 52], [25, 71], [46, 62], [46, 48], [33, 35], [23, 35]] },
  { id: 'north-america', label: 'North America', frame: [[-166, 66], [-160, 56], [-124, 40], [-83, 7.5], [-60, 11], [-53, 48], [-62, 80], [-105, 77]] },
  { id: 'south-america', label: 'South America', frame: [[-81, -5], [-72, 12.5], [-35, -7], [-68, -55.5], [-52, 5]] },
  { id: 'oceania', label: 'Oceania', frame: [[113, -24], [134, 8], [147, -43], [168, -47], [186, -14], [184, -21], [171, 9]] },
];

export const MODES = [
  { id: 'find', label: 'Find it' },
  { id: 'name', label: 'Name it' },
  { id: 'explore', label: 'Explore' },
];

// `tier` is the hardest group of countries included, `round` the number asked per round.
export const DIFFICULTIES = [
  { id: 'easy', label: 'Easy', tier: 1, round: 6, points: 5 },
  { id: 'medium', label: 'Medium', tier: 2, round: 10, points: 10 },
  { id: 'hard', label: 'Hard', tier: 3, round: 15, points: 20 },
];

// Share of the points left after 0, 1, 2 or 3 mistakes (a hint counts as one).
export const POINTS_LEFT = [1, 0.5, 0.25, 0];
export const MAX_MISTAKES = POINTS_LEFT.length - 1;
export const STREAK_FOR_DOUBLE = 3;

export const GAME_STORAGE_KEY = 'earth-map-game-state-v3';

const byId = (list) => Object.fromEntries(list.map((item) => [item.id, item]));
export const regionById = byId(REGIONS);
export const difficultyById = byId(DIFFICULTIES);
