# Address Hover Map (prototype)

Hover a US street address on any web page → a pin appears → hover the pin → a map pops up
centred on the address (~10 miles across) with +/- zoom. Pro: driving route from your home address.

Stack: MapLibre GL JS (bundled) + OpenFreeMap tiles (free, no key) + Geoapify geocoding/routing.

## Install in Chrome or Edge

1. Open `chrome://extensions` (or `edge://extensions`) and turn on **Developer mode**.
2. Click **Load unpacked** and choose the `extension` folder.
3. The settings page opens. Paste your Geoapify key, click **Test**, add a home address, **Save**.
4. To try it on `test-page.html`: on the extension's **Details** page, turn on
   **Allow access to file URLs**, then open the file in the browser. (Any normal website works without this.)

After editing any file, click the reload icon on the extension card and refresh the page you're testing.

## Files

| File | Role |
|---|---|
| `manifest.json` | Manifest V3: permissions, content script, settings page |
| `address.js` | The US address pattern (needs number + street suffix + city + state) |
| `content.js` | Hover detection, pin, popup window (X / hover-away close, draggable header) |
| `map.html` / `map.js` | The map inside the popup: geocode, marker, zoom, route |
| `geo.js` | Geoapify calls, with geocode results cached locally |
| `options.html` / `options.js` | Settings |
| `background.js` | Right-click “Show on map” fallback for addresses the pattern misses |

## Settings

- **Open the map when I…** hover the pin (default) · click the pin · rest on the address (no pin)
- **Close the map…** only with the X (default) · when the mouse moves away
- **Also detect "City, ST"**: on listing sites (Facebook, Craigslist, OfferUp, Nextdoor; default) ·
  everywhere · never. City matches show a gray pin at the city center, a 20-mile view, and "~" on route times.
- **Initial map width** in miles (default 10)
- **Unlock Pro**: checkbox standing in for a real purchase

## Not production-ready yet

- The Geoapify key lives in the extension. Before publishing, move the calls behind a small
  server (e.g. a Cloudflare Worker) that holds the key and checks Pro status (e.g. ExtensionPay).
- US addresses only; addresses without a house number need the right-click menu.
- Firefox needs a `background.scripts` entry instead of `service_worker`.
