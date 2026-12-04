// Downloads real road, building and park data for the map area from OpenStreetMap
// and saves it as public/data/<area>.json, which the game loads at start-up.
//
//   npm run fetch-map            (Sengkang)
//   node scripts/fetch-osm.mjs sengkang
import { writeFile, mkdir } from 'node:fs/promises';
import { AREAS, downloadOverpass, convertOverpass } from '../src/map/osm.js';

const id = process.argv[2] || 'sengkang';
const area = AREAS[id];
if (!area) {
  console.error(`Unknown area "${id}". Known: ${Object.keys(AREAS).join(', ')}`);
  process.exit(1);
}

console.log(`Downloading ${area.name} from OpenStreetMap...`);
const raw = await downloadOverpass(area, {
  // Overpass servers turn away requests that don't say who they are.
  headers: { 'User-Agent': 'DriveSG-map-builder/0.1' },
  retries: 3,
  log: (m) => console.warn('  ' + m),
});
const map = convertOverpass(raw, area);
if (map.roads.length < 50) {
  console.error(`Only ${map.roads.length} roads came back, which looks wrong. Not saving.`);
  process.exit(1);
}
await mkdir('public/data', { recursive: true });
const out = `public/data/${id}.json`;
await writeFile(out, JSON.stringify(map));
console.log(
  `Saved ${out}: ${map.roads.length} roads, ${map.buildings.length} buildings, ` +
    `${map.signals.length} traffic signals, ${map.areas.length} parks/water.`,
);
