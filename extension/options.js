const form = document.getElementById('form');
const TEST_ADDRESS = '1600 Pennsylvania Ave NW, Washington, DC 20500';

function say(id, text, kind = '') {
  const el = document.getElementById(id);
  el.textContent = text;
  el.className = 'msg' + (kind ? ' ' + kind : '');
}

async function load() {
  const s = await getSettings();
  form.apiKey.value = s.apiKey;
  form.homeText.value = s.home?.text || '';
  if (s.home) say('homeMsg', 'Found: ' + s.home.formatted, 'ok');
  form.openMode.value = s.openMode;
  form.closeMode.value = s.closeMode;
  form.cityMode.value = s.cityMode;
  form.viewMiles.value = s.viewMiles;
  form.pro.checked = s.pro;
}

document.getElementById('testKey').addEventListener('click', async () => {
  const key = form.apiKey.value.trim();
  if (!key) return say('keyMsg', 'Paste a key first.', 'error');
  say('keyMsg', 'Checking…');
  try {
    const hit = await geocode(TEST_ADDRESS, key, { useCache: false });
    say('keyMsg', hit ? 'Key works.' : 'Key accepted, but the test lookup found nothing.', hit ? 'ok' : 'error');
  } catch (err) {
    say('keyMsg', err.message, 'error');
  }
});

form.addEventListener('submit', async e => {
  e.preventDefault();
  const prev = await getSettings();
  const next = {
    apiKey: form.apiKey.value.trim(),
    openMode: form.openMode.value,
    closeMode: form.closeMode.value,
    cityMode: form.cityMode.value,
    viewMiles: Math.min(200, Math.max(1, Math.round(+form.viewMiles.value) || DEFAULT_SETTINGS.viewMiles)),
    pro: form.pro.checked,
    home: prev.home,
  };

  const homeText = form.homeText.value.trim();
  if (!homeText) {
    next.home = null;
    say('homeMsg', '');
  } else if (homeText !== prev.home?.text) {
    if (!next.apiKey) {
      say('homeMsg', 'Add an API key so the home address can be looked up.', 'error');
    } else {
      say('homeMsg', 'Looking up…');
      try {
        const hit = await geocode(homeText, next.apiKey);
        if (hit) {
          next.home = { text: homeText, lat: hit.lat, lon: hit.lon, formatted: hit.formatted };
          say('homeMsg', 'Found: ' + hit.formatted, 'ok');
        } else {
          say('homeMsg', 'Couldn’t find that address. Try adding city and state.', 'error');
        }
      } catch (err) {
        say('homeMsg', err.message, 'error');
      }
    }
  }

  await chrome.storage.sync.set(next);
  say('saveMsg', 'Saved.', 'ok');
  setTimeout(() => say('saveMsg', ''), 2000);
});

load();
