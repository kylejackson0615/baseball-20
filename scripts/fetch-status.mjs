// Gets fresh 40-man rosters and announced retirements from Wikipedia, for update-status.mjs. Two small requests, no key needed.
//   npm run status:refresh        fetches, then rebuilds data/status.json. Restart the server afterwards.
// Nothing is replaced unless all 30 rosters came back and look right.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const API = 'https://en.wikipedia.org/w/api.php?format=json&formatversion=2&';
const clean = (s) => s.replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
// The 40-man roster in a roster template: everyone before the non-roster, staff and other lists.
export function parseRosterPage(text) {
  const parts = {}; let key = null; const body = text.replace(/<!--[\s\S]*?-->/g, '').split('<noinclude>')[0];
  for (const line of body.split('\n')) { const m = line.match(/^\|\s*([\w-]+)\s*=(.*)$/); if (m) { key = m[1]; parts[key] = `${m[2]}\n`; } else if (key) parts[key] += `${line}\n`; }
  const names = (k) => [...(parts[k] ?? '').matchAll(/\{\{MLBplayer\|[^|}]*\|(?:\[\[([^\]|]+)(?:\|([^\]]+))?\]\]|([^}\n]+))\}\}/g)].map(([, page, shown, bare]) => {
    const name = clean(shown ?? bare ?? page.replace(/ \(.*\)$/, '')); const note = page?.match(/\((.*)\)$/)?.[1]; const born = note?.match(/born \d{4}/)?.[0];
    return born ? `${name} (${born})` : note && note !== 'baseball' ? `${name} (${note.replace('left-handed pitcher', 'pitcher')})` : name;
  });
  return { players: ['Pitchers', 'Two-way', 'Catchers', 'Infielders', 'Outfielders', 'DH', '60DayIL', 'COVID'].flatMap(names), restricted: names('Restricted') };
}
export const parseRetired = (text) => [...text.replace(/<ref[\s\S]*?(?:<\/ref>|\/>)/g, '').matchAll(/^\*\s*\[\[([^\]|]+)(?:\|([^\]]+))?\]\]\s*(?:&ndash;|–|-)?\s*(.*)$/gm)].filter(([, , , note]) => !/\b(?:manager|coach)\b/i.test(note)).map(([, page, shown, note]) => `${clean(shown ?? page.replace(/ \(.*\)$/, ''))} | ${clean(note)}`);

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const at = (f) => new URL(`../data/status/${f}`, import.meta.url); const old = readFileSync(at('rosters.txt'), 'utf8'); const clubs = [...old.matchAll(/^= (\S+) \| ([^|]+) \|/gm)].map(([, id, name]) => ({ id, name: name.trim() }));
  const get = async (q) => { const r = await fetch(API + q, { headers: { 'user-agent': 'Baseball20/1.0 (personal, non-commercial game)' }, signal: AbortSignal.timeout(30000) }); if (!r.ok) throw new Error(`Wikipedia answered ${r.status}`); return r.json(); };
  const day = new Date().toLocaleDateString('en-CA'); const year = process.argv[2] ?? (new Date().getMonth() < 2 ? new Date().getFullYear() - 1 : new Date().getFullYear());
  try {
    const titles = clubs.map((c) => `Template:${c.name} roster`); const { query } = await get(`action=query&prop=revisions&rvprop=content|timestamp&rvslots=main&titles=${encodeURIComponent(titles.join('|'))}`); const pages = new Map(query.pages.map((p) => [p.title, p.revisions?.[0]]));
    const rows = clubs.map((c, i) => { const p = pages.get(titles[i]); if (!p) throw new Error(`No roster page for ${c.name}`); const r = parseRosterPage(p.slots.main.content); if (r.players.length < 25 || r.players.length > 60) throw new Error(`${c.name} has ${r.players.length} players, which looks wrong`); return `= ${c.id} | ${c.name} | ${p.timestamp}\n${r.players.join('; ')}${r.restricted.length ? `\nR: ${r.restricted.join('; ')}` : ''}`; });
    const page = `${year}_Major_League_Baseball_season`; const toc = await get(`action=parse&prop=tocdata&page=${page}`); const s = toc.parse.tocdata.sections.find((x) => /^Retire(?:ments|d players)$/.test(x.line)); if (!s) throw new Error(`No retirements section on ${page}`);
    const gone = parseRetired((await get(`action=parse&prop=wikitext&section=${s.index}&page=${page}`)).parse.wikitext); const head = (t) => t.split('\n').filter((l) => l.startsWith('#')).join('\n').replace(/read \d{4}-\d\d-\d\d/, `read ${day}`);
    const before = readFileSync(at('retired.txt'), 'utf8'); const known = new Set(before.split('\n').filter((l) => l && !l.startsWith('#')).map((l) => l.split('|')[0].trim())); // earlier retirements stay
    writeFileSync(at('rosters.txt'), `${head(old)}\n${rows.join('\n')}\n`); writeFileSync(at('retired.txt'), `${head(before)}\n${before.split('\n').filter((l) => l && !l.startsWith('#')).concat(gone.filter((g) => !known.has(g.split('|')[0].trim()))).join('\n')}\n`);
    console.log(`Saved 30 rosters and ${gone.length} retirements from ${year}, read ${day}.`);
  } catch (e) { console.error(`Nothing was changed. ${e.message}.`); process.exit(1); }
}
