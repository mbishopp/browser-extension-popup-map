// Geoapify calls. In a shipped product these would go through your own small
// backend so the API key isn't inside the extension and Pro can be enforced.
const GEOAPIFY = 'https://api.geoapify.com/v1';

// Result types that mean "somewhere in this area", not a specific building.
const AREA_TYPES = ['city', 'postcode', 'suburb', 'district', 'county', 'state', 'country'];

// kind 'city' restricts the lookup to cities, so "Springfield, IL" can't land on a street.
async function geocode(text, apiKey, { useCache = true, kind = 'any' } = {}) {
  const cacheKey = `geo:${kind}:` + text.toLowerCase().replace(/\s+/g, ' ').trim();
  if (useCache) {
    const cached = (await chrome.storage.local.get(cacheKey))[cacheKey];
    if (cached) return cached;
  }
  const type = kind === 'city' ? '&type=city' : '';
  const url = `${GEOAPIFY}/geocode/search?text=${encodeURIComponent(text)}${type}&limit=1&format=json&apiKey=${encodeURIComponent(apiKey)}`;
  const data = await getJson(url, 'Geocoding');
  const r = data.results?.[0];
  if (!r) return null;
  const place = {
    lat: r.lat,
    lon: r.lon,
    formatted: r.formatted,
    confidence: r.rank?.confidence ?? 1,
    approximate: kind === 'city' || AREA_TYPES.includes(r.result_type),
  };
  await chrome.storage.local.set({ [cacheKey]: place });
  return place;
}

async function route(from, to, apiKey) {
  const waypoints = `${from.lat},${from.lon}|${to.lat},${to.lon}`;
  const url = `${GEOAPIFY}/routing?waypoints=${encodeURIComponent(waypoints)}&mode=drive&apiKey=${encodeURIComponent(apiKey)}`;
  const data = await getJson(url, 'Routing');
  const f = data.features?.[0];
  if (!f) throw new Error('No driving route found.');
  return { geometry: f.geometry, meters: f.properties.distance, seconds: f.properties.time };
}

async function getJson(url, what) {
  const res = await fetch(url);
  if (res.status === 401 || res.status === 403) throw new Error('Geoapify rejected the API key. Check it in settings.');
  if (res.status === 429) throw new Error('Geoapify daily limit reached.');
  if (!res.ok) throw new Error(`${what} failed (HTTP ${res.status}).`);
  return res.json();
}
