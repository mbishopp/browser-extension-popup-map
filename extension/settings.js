// Shared by the content script, map page and options page.
const DEFAULT_SETTINGS = {
  apiKey: '',
  home: null,            // { text, lat, lon, formatted } once geocoded
  closeMode: 'x',        // 'x' = only the X closes it, 'hoverAway' = closes when the mouse leaves
  openMode: 'pinHover',  // 'pinHover' | 'pinClick' | 'addressHover'
  viewMiles: 10,         // width of the initial map view
  cityMode: 'listings',  // "City, ST" fallback: 'off' | 'listings' (LISTING_HOSTS) | 'everywhere'
  pro: false,            // stand-in for a real payment check
};

// Sites that usually show only a city, where the "City, ST" fallback is on by default.
const LISTING_HOSTS = /(^|\.)(facebook\.com|craigslist\.org|offerup\.com|nextdoor\.com)$/;

function getSettings() {
  return chrome.storage.sync.get(DEFAULT_SETTINGS);
}
