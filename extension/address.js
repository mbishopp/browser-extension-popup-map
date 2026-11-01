// US street-address matcher. Deliberately requires a state code so ordinary
// sentences containing a number and "Way" or "Court" don't match. Anything it
// misses can still be mapped with the right-click menu.
const STREET_SUFFIXES = [
  'Street', 'St', 'Avenue', 'Ave', 'Av', 'Road', 'Rd', 'Boulevard', 'Blvd', 'Drive', 'Dr',
  'Lane', 'Ln', 'Court', 'Ct', 'Way', 'Place', 'Pl', 'Parkway', 'Pkwy', 'Highway', 'Hwy',
  'Circle', 'Cir', 'Terrace', 'Ter', 'Trail', 'Trl', 'Square', 'Sq', 'Loop', 'Pike', 'Plaza',
  'Plz', 'Expressway', 'Expy', 'Freeway', 'Fwy', 'Route', 'Rte', 'Row', 'Run', 'Path', 'Alley',
  'Aly', 'Crossing', 'Xing', 'Point', 'Pt', 'Ridge', 'Commons', 'Center', 'Ctr', 'Broadway',
];

const US_STATES =
  'AL|AK|AZ|AR|CA|CO|CT|DE|DC|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|' +
  'NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY|PR';

const ADDRESS_RE = new RegExp(
  String.raw`\b\d{1,6}[A-Z]?(?:-\d{1,5})?\s+` +                                  // house number
  String.raw`(?:[A-Za-z0-9.'-]+\s+){0,5}?` +                                     // street name
  String.raw`(?:${STREET_SUFFIXES.flatMap(s => [s, s.toUpperCase()]).join('|')})\b\.?` +
  String.raw`(?:\s+(?:N|S|E|W|NE|NW|SE|SW)\b\.?)?` +                             // NW, SE...
  String.raw`(?:,?\s*(?:#|Apt\.?|Suite|Ste\.?|Unit|Fl\.?|Floor|Bldg\.?)\s*[A-Za-z0-9-]+)?` +
  String.raw`,?\s+[A-Za-z.'-]+(?:\s[A-Za-z.'-]+){0,3},?\s+` +                    // city
  String.raw`(?:${US_STATES})\b\.?` +
  String.raw`(?:\s+\d{5}(?:-\d{4})?)?`,                                          // ZIP
  'g'
);

// City-level fallback for listing sites that hide the street address:
// "Springfield, IL" or "St. Louis, MO 63101". Capitalized words and a comma are
// required to keep false hits in ordinary prose down.
const CITY_RE = new RegExp(
  String.raw`\b[A-Z][A-Za-z.'-]*(?:[ \t][A-Z][A-Za-z.'-]*){0,3},\s*` +
  String.raw`(?:${US_STATES})\b` +
  String.raw`(?:\s+\d{5}(?:-\d{4})?)?`,
  'g'
);

function toHit(m, kind) {
  return {
    kind,
    start: m.index,
    end: m.index + m[0].length,
    // Line breaks become commas so "233 S. Wacker Dr.<br>Chicago" geocodes cleanly.
    text: m[0].replace(/,?\s*\n\s*/g, ', ').replace(/\s+/g, ' ').trim(),
  };
}

// Street addresses always; "City, ST" only where it doesn't overlap one.
function findAddresses(text, { cities = false } = {}) {
  const found = [...text.matchAll(ADDRESS_RE)].map(m => toHit(m, 'street'));
  if (cities) {
    for (const m of text.matchAll(CITY_RE)) {
      const hit = toHit(m, 'city');
      if (!found.some(f => hit.start < f.end && hit.end > f.start)) found.push(hit);
    }
  }
  return found;
}
