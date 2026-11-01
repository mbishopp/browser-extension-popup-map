// Runs inside the popup's iframe (an extension page, so the host page's
// security policy can't block the map).
// Manifest V3 forbids blob: workers, so MapLibre gets a packaged worker file.
maplibregl.setWorkerUrl('lib/maplibre-gl-csp-worker.js');

const TILE_STYLE = 'https://tiles.openfreemap.org/styles/liberty';
const params = new URLSearchParams(location.search);
const query = params.get('q') || '';
const kind = params.get('kind') || 'any';
const CITY_VIEW_MILES = 20;   // a city needs a wider view than one building
const statusEl = document.getElementById('status');
const routeBtn = document.getElementById('route');

function setStatus(main, sub = '', isError = false) {
  statusEl.className = isError ? 'error' : '';
  statusEl.textContent = main;
  if (sub) {
    const s = document.createElement('span');
    s.className = 'sub';
    s.textContent = sub;
    statusEl.append(s);
  }
}

// A box roughly `miles` wide centred on the point.
function boundsAround(lat, lon, miles) {
  const r = miles / 2;
  const dLat = r / 69;
  const dLon = r / (69 * Math.cos(lat * Math.PI / 180));
  return [[lon - dLon, lat - dLat], [lon + dLon, lat + dLat]];
}

function showPlace(place) {
  setStatus(place.formatted,
    place.approximate ? 'Approximate — exact address not listed, pin is the city center.'
      : place.confidence < 0.7 ? 'Approximate match — check the pin.' : '');
}

function settingsButton(label) {
  routeBtn.hidden = false;
  routeBtn.className = 'secondary';
  routeBtn.textContent = label;
  routeBtn.onclick = () => chrome.runtime.openOptionsPage();
}

async function main() {
  const settings = await getSettings();
  if (!settings.apiKey) {
    setStatus('Add your Geoapify API key to get started.', '', true);
    settingsButton('Open settings');
    return;
  }

  let place;
  try {
    place = await geocode(query, settings.apiKey, { kind });
  } catch (err) {
    setStatus(err.message, '', true);
    return;
  }
  if (!place) {
    setStatus('Couldn’t find that address.', query, true);
    return;
  }

  const viewMiles = place.approximate ? Math.max(settings.viewMiles, CITY_VIEW_MILES) : settings.viewMiles;
  const startBounds = boundsAround(place.lat, place.lon, viewMiles);
  const map = new maplibregl.Map({
    container: 'map',
    style: TILE_STYLE,
    bounds: startBounds,
    attributionControl: false,
  });
  map.ready = new Promise(res => map.once('load', res));
  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
  map.addControl(new maplibregl.AttributionControl({
    compact: true,
    customAttribution: '<a href="https://www.geoapify.com/" target="_blank">Powered by Geoapify</a>',
  }));
  map.on('error', e => console.warn('Map error', e.error));
  new maplibregl.Marker({ color: place.approximate ? '#868e96' : '#d6336c' })
    .setLngLat([place.lon, place.lat]).addTo(map);

  showPlace(place);
  setupRoute(map, place, settings, startBounds);
}

function setupRoute(map, place, settings, startBounds) {
  if (!settings.home) return settingsButton('Set home for routes');
  routeBtn.hidden = false;

  if (!settings.pro) {
    routeBtn.className = 'secondary';
    routeBtn.textContent = 'Route from home · Pro';
    routeBtn.onclick = () => {
      setStatus('Routes from home are a Pro feature.', 'Prototype: tick “Unlock Pro” in settings.');
      chrome.runtime.openOptionsPage();
    };
    return;
  }

  let shown = false;
  let homeMarker = null;
  routeBtn.className = '';
  routeBtn.textContent = 'Route from home';
  routeBtn.onclick = async () => {
    if (shown) {
      map.removeLayer('route-line');
      map.removeLayer('route-casing');
      map.removeSource('route');
      homeMarker.remove();
      map.fitBounds(startBounds, { duration: 400 });
      showPlace(place);
      routeBtn.textContent = 'Route from home';
      shown = false;
      return;
    }

    routeBtn.disabled = true;
    try {
      const r = await route(settings.home, place, settings.apiKey);
      await map.ready;
      map.addSource('route', { type: 'geojson', data: { type: 'Feature', geometry: r.geometry, properties: {} } });
      map.addLayer({ id: 'route-casing', type: 'line', source: 'route',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': '#fff', 'line-width': 8 } });
      map.addLayer({ id: 'route-line', type: 'line', source: 'route',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': '#1c7ed6', 'line-width': 5 } });
      homeMarker = new maplibregl.Marker({ color: '#1c7ed6', scale: 0.8 })
        .setLngLat([settings.home.lon, settings.home.lat]).addTo(map);

      const b = new maplibregl.LngLatBounds();
      const lines = r.geometry.type === 'MultiLineString' ? r.geometry.coordinates : [r.geometry.coordinates];
      lines.flat().forEach(c => b.extend(c));
      map.fitBounds(b, { padding: 40, duration: 600 });

      const miles = (r.meters / 1609.344).toFixed(1);
      const mins = Math.round(r.seconds / 60);
      const time = mins >= 60 ? `${Math.floor(mins / 60)} h ${mins % 60} min` : `${mins} min`;
      const about = place.approximate ? '~' : '';
      setStatus(`${about}${miles} mi · ${about}${time} drive`,
        `From home to ${place.formatted}${place.approximate ? ' (city center)' : ''}`);
      routeBtn.textContent = 'Hide route';
      shown = true;
    } catch (err) {
      setStatus(err.message, '', true);
    } finally {
      routeBtn.disabled = false;
    }
  };
}

main();
