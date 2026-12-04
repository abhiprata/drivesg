import { AREAS, downloadOverpass, convertOverpass } from './osm.js';
import { buildFallbackMap } from './fallback.js';

const CACHE_KEY = (id) => `drivesg-map-${id}-v1`;

// Order: baked file shipped with the app, then a copy saved on this device,
// then a live download from OpenStreetMap, then the practice town.
export async function loadMap(id, onStatus = () => {}) {
  const area = AREAS[id];
  try {
    onStatus('Loading Sengkang roads...');
    const res = await fetch(`${import.meta.env.BASE_URL}data/${id}.json`, { cache: 'no-cache' });
    if (res.ok) {
      const data = await res.json();
      if (data && data.roads && data.roads.length) return data;
    }
  } catch { /* fall through */ }

  try {
    const cached = localStorage.getItem(CACHE_KEY(id));
    if (cached) {
      const data = JSON.parse(cached);
      if (data && data.roads && data.roads.length) return data;
    }
  } catch { /* storage may be blocked */ }

  if (area && navigator.onLine !== false) {
    try {
      onStatus('Downloading live map from OpenStreetMap (first time only)...');
      const raw = await withTimeout(downloadOverpass(area), 45000);
      const data = convertOverpass(raw, area);
      if (data.roads.length > 20) {
        try { localStorage.setItem(CACHE_KEY(id), JSON.stringify(data)); } catch { /* too big or blocked */ }
        return data;
      }
    } catch (err) {
      console.warn('Live map download failed:', err);
    }
  }

  onStatus('Using the practice town layout...');
  return buildFallbackMap();
}

function withTimeout(promise, ms) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error('timed out')), ms)),
  ]);
}
