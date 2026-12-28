// Birthplaces. One spelling per country, the words people use for it, and records that don't settle a modern country.
// "Is he Japanese?" is read as "Was he born in Japan?". Citizenship, ancestry and national teams are never used.
// name | other spellings | adjectives
const TABLE = `USA|united states,united states of america,america,us,u s,usa,u s a,the states|american
Puerto Rico|pr,p r|puerto rican
Dominican Republic|dr,d r,dominican rep,dom,the dominican|dominican
Venezuela||venezuelan
Cuba||cuban
Japan||japanese
South Korea|korea,republic of korea,kor|korean,south korean
Canada|can|canadian
Mexico||mexican
Panama||panamanian
Panama Canal Zone|canal zone|
Colombia||colombian
Nicaragua||nicaraguan
Australia||australian
Curacao||curacaoan
Aruba||aruban
Taiwan|chinese taipei|taiwanese
China||chinese
United Kingdom|uk,u k,great britain,britain|british
England||english
Scotland||scottish
Wales||welsh
Northern Ireland||northern irish
Ireland|republic of ireland|irish
Germany|west germany,east germany|german
Netherlands|holland|dutch
France||french
Italy||italian
Spain||spanish
Portugal||portuguese
Belgium||belgian
Switzerland||swiss
Austria||austrian
Hungary||hungarian
Poland||polish
Czech Republic|czechia|czech
Slovakia||slovak,slovakian
Russia|russian federation|russian
Ukraine||ukrainian
Belarus||
Lithuania||lithuanian
Latvia||latvian
Finland||finnish
Sweden||swedish
Norway||norwegian
Denmark||danish
Greece||greek
Croatia||croatian
Serbia||serbian
Slovenia||slovenian
Jamaica||jamaican
Bahamas|the bahamas|bahamian
U.S. Virgin Islands|v i,virgin islands,u s virgin islands,us virgin islands|
Honduras||honduran
Belize|british honduras|belizean
Guatemala||guatemalan
Costa Rica||costa rican
El Salvador||salvadoran
Haiti||haitian
Brazil||brazilian
Argentina||argentine,argentinian
Peru||peruvian
Ecuador||ecuadorian
Philippines|the philippines|filipino
Vietnam|viet nam|vietnamese
Hong Kong||
Singapore||
Indonesia||indonesian
India||indian
New Zealand||
South Africa||south african
Saudi Arabia||
Afghanistan||afghan
Guam||
American Samoa||
Lebanon||lebanese
Israel||israeli
Bermuda||bermudian
At Sea||`;

export const PLACES = new Set(); export const PLACE_NAMES = {}; export const ADJECTIVES = {};
for (const line of TABLE.split('\n')) {
  const [name, other, adj] = line.split('|'); PLACES.add(name);
  for (const n of [name.toLowerCase().replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim(), ...other.split(',').filter(Boolean)]) PLACE_NAMES[n] = name;
  for (const a of adj.split(',').filter(Boolean)) ADJECTIVES[a] = name;
}
// Parts of the United Kingdom. A record that only says "United Kingdom" leaves these open.
const UK = ['England', 'Scotland', 'Wales', 'Northern Ireland'];
// Records written for a state or territory that no longer exists. For the modern countries listed, the answer stays open.
const OPEN = {
  'Panama Canal Zone': ['USA', 'Panama'],
  'Austria-Hungary': ['Austria', 'Hungary', 'Czech Republic', 'Slovakia', 'Poland', 'Ukraine', 'Croatia', 'Slovenia', 'Serbia', 'Italy'],
  'Russian Empire': ['Russia', 'Ukraine', 'Belarus', 'Poland', 'Lithuania', 'Latvia', 'Finland'],
  'Soviet Union': ['Russia', 'Ukraine', 'Belarus', 'Lithuania', 'Latvia'],
  Prussia: ['Germany', 'Poland', 'Russia'], Czechoslovakia: ['Czech Republic', 'Slovakia'], Yugoslavia: ['Croatia', 'Serbia', 'Slovenia'],
};
const OLD = { 'austria hungary': 'Austria-Hungary', 'austro hungarian empire': 'Austria-Hungary', 'russian empire': 'Russian Empire', ussr: 'Soviet Union', 'soviet union': 'Soviet Union', prussia: 'Prussia', czechoslovakia: 'Czechoslovakia', yugoslavia: 'Yugoslavia' };

const plain = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z]+/g, ' ').trim();
// A source's birthplace in this app's spelling. Unrecognised text is kept as written; blank or "Unknown" is null.
export function countryOf(raw) {
  const k = plain(raw ?? ''); if (!k || /^(unknown|na|n a|none|undetermined)$/.test(k)) return null;
  return OLD[k] ?? PLACE_NAMES[k] ?? String(raw).trim();
}

// 'yes', 'no' or 'unknown' for "born in <place>?"
export function bornIn(p, place) {
  const c = countryOf(p.country); if (!c) return 'unknown';
  if (c === place) return 'yes';
  if (UK.includes(place)) { if (c !== 'United Kingdom') return UK.includes(c) || c !== place ? 'no' : 'unknown'; const part = countryOf(p.birthState); return UK.includes(part) ? (part === place ? 'yes' : 'no') : 'unknown'; }
  if (place === 'United Kingdom') return UK.includes(c) ? 'yes' : 'no';
  if (OPEN[c]?.includes(place)) return 'unknown';
  // Records say "Russia" or "Germany" for births before 1918, when their borders took in what are now other countries.
  if (p.born && +p.born.slice(0, 4) < 1918 && (c === 'Russia' ? OPEN['Russian Empire'] : c === 'Germany' ? ['Poland'] : c === 'Austria' ? OPEN['Austria-Hungary'] : []).includes(place)) return 'unknown';
  if (!PLACES.has(c) && !OPEN[c]) return 'unknown'; // a spelling this app doesn't know could mean any country
  return 'no';
}
