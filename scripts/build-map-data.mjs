// Builds the map files the game loads, from Natural Earth 1:50m data (world-atlas package):
//   public/map/world-low.json   light outlines, used for the globe
//   public/map/world-high.json  detailed outlines, used once you zoom in
//   public/flags/*.svg          one flag per playable country
//   src/data/borders.js         which playable countries touch each other
// Run with `npm run build:map` after editing src/data/countries.js.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { geoArea, geoCentroid, geoDistance } from 'd3-geo';
import { feature, mergeArcs, neighbors, quantize } from 'topojson-client';
import { filter, presimplify, simplify, sphericalTriangleArea } from 'topojson-simplify';
import { COUNTRIES } from '../src/data/countries.js';

const require = createRequire(import.meta.url);
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const COLOR_COUNT = 7;

const source = JSON.parse(fs.readFileSync(require.resolve('world-atlas/countries-50m.json'), 'utf8'));
const byNumeric = new Map(COUNTRIES.map((c) => [c.n3, c]));

// Pieces the source draws separately but that belong to a playable country here, so that
// tapping them counts as tapping that country.
const PART_OF = { 'N. Cyprus': '196', Somaliland: '706' };
// Specks with no name anyone would recognise, or that share an ID with a country.
const DROP = new Set(['Ashmore and Cartier Is.', 'Indian Ocean Ter.', 'Siachen Glacier']);
// Where an unplayable territory is shown when a single continent is open.
const TERRITORY_REGION = {
  Greenland: 'north-america', 'Puerto Rico': 'north-america', Bermuda: 'north-america',
  'Falkland Is.': 'south-america', 'New Caledonia': 'oceania', Kosovo: 'europe',
  'Faeroe Is.': 'europe', 'Åland': 'europe', 'Isle of Man': 'europe', Jersey: 'europe', Guernsey: 'europe',
  'Hong Kong': 'asia', Macao: 'asia',
};
// Archipelagos whose biggest island is far from where people expect the country to be.
const CENTER = { KI: [173.03, 1.42] };

const groups = new Map();
for (const g of source.objects.countries.geometries) {
  const name = g.properties.name;
  if (DROP.has(name)) continue;
  const key = PART_OF[name] ?? g.id ?? name;
  if (!groups.has(key)) groups.set(key, { name, parts: [] });
  const group = groups.get(key);
  if (!PART_OF[name]) group.name = name;
  group.parts.push(g);
}

const geometries = [...groups].map(([key, { name, parts }]) => {
  const country = byNumeric.get(key);
  const shape = parts.length > 1 ? mergeArcs(source, parts) : { type: parts[0].type, arcs: parts[0].arcs };
  return {
    ...shape,
    properties: country
      ? { id: country.id, region: country.region }
      : { id: `x-${key}`, name, region: TERRITORY_REGION[name] ?? null, territory: true },
  };
});

const missing = COUNTRIES.filter((c) => !groups.has(c.n3));
if (missing.length) throw new Error(`Not on the map: ${missing.map((c) => c.name).join(', ')}`);

const topology = { ...source, objects: { countries: { type: 'GeometryCollection', geometries } } };

// Borders, then a colour per country that differs from all of its neighbours.
const touching = neighbors(geometries);
const colors = [];
const used = new Array(COLOR_COUNT).fill(0);
geometries.map((_, i) => i).sort((a, b) => touching[b].length - touching[a].length).forEach((i) => {
  const taken = new Set(touching[i].map((j) => colors[j]));
  const free = used.map((n, c) => [n, c]).filter(([, c]) => !taken.has(c)).sort((a, b) => a[0] - b[0]);
  colors[i] = free[0][1];
  used[colors[i]]++;
});

const degrees = (radians) => (radians * 180) / Math.PI;
const round = (n, d = 2) => Number(n.toFixed(d));
const polygonsOf = (geometry) => (geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates);

const pieces = new Map(); // geometry -> area of each of its polygons, and which is the largest
geometries.forEach((g, i) => {
  const polygons = polygonsOf(feature(topology, g).geometry).map((coordinates) => ({ type: 'Polygon', coordinates }));
  const areas = polygons.map((p) => geoArea(p));
  const mainIndex = areas.indexOf(Math.max(...areas));
  const main = polygons[mainIndex];
  pieces.set(g, { areas, mainIndex });
  const center = CENTER[g.properties.id] ?? geoCentroid(main);
  const reach = (list) => degrees(Math.max(...list.flatMap((p) => p.coordinates[0].map((pt) => geoDistance(center, pt)))));
  Object.assign(g.properties, {
    center: center.map((n) => round(n)),
    reach: round(reach(polygons)), // angle covering every island, for culling
    size: round(CENTER[g.properties.id] ? 0.3 : reach([main])), // angle covering the main landmass
    color: colors[i],
  });
});

// Drops islets under `minIsland`, but never a country's largest piece: a country that
// vanishes is a country nobody can find.
function withoutIslets(minIsland) {
  const kept = geometries.map((g) => {
    if (g.type !== 'MultiPolygon') return g;
    const { areas, mainIndex } = pieces.get(g);
    return { ...g, arcs: g.arcs.filter((_, i) => i === mainIndex || areas[i] >= minIsland) };
  });
  return filter({ ...topology, objects: { countries: { type: 'GeometryCollection', geometries: kept } } });
}

// Areas are in steradians: 1e-6 is roughly 40 square kilometres.
function write(file, { minIsland, minDetail, grid }) {
  const output = quantize(simplify(presimplify(withoutIslets(minIsland), sphericalTriangleArea), minDetail), grid);
  const text = JSON.stringify(output);
  fs.writeFileSync(path.join(root, 'public/map', file), text);
  const points = output.arcs.reduce((n, arc) => n + arc.length, 0);
  console.log(`${file}: ${(text.length / 1024).toFixed(0)} KB, ${points} points`);
}

fs.mkdirSync(path.join(root, 'public/map'), { recursive: true });
fs.mkdirSync(path.join(root, 'public/flags'), { recursive: true });
write('world-low.json', { minIsland: 1.5e-5, minDetail: 6e-6, grid: 1e4 });
write('world-high.json', { minIsland: 4e-7, minDetail: 3e-7, grid: 1e5 });

const borders = Object.fromEntries(geometries.flatMap((g, i) => (g.properties.territory ? [] : [[
  g.properties.id,
  touching[i].map((j) => geometries[j].properties).filter((p) => !p.territory).map((p) => p.id).sort(),
]])).sort());
fs.writeFileSync(path.join(root, 'src/data/borders.js'),
  `// Generated by scripts/build-map-data.mjs. Do not edit by hand.\nexport default ${JSON.stringify(borders, null, 0).replaceAll('],"', '],\n"')};\n`);

const flagDir = path.join(root, 'node_modules/country-flag-icons/3x2');
for (const { id } of COUNTRIES) {
  fs.copyFileSync(path.join(flagDir, `${id}.svg`), path.join(root, 'public/flags', `${id}.svg`));
}
console.log(`${COUNTRIES.length} countries, ${geometries.length - COUNTRIES.length} territories, colours used: ${used.join(' ')}`);
