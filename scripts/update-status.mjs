// Works out who is active, who has retired and who is on a major league roster now, and writes data/status.json.
// Run it whenever rosters change. The player database isn't touched.
//
//   node scripts/update-status.mjs [--register <Chadwick register data folder>] [--check]
//     https://github.com/chadwickbureau/register   who has played professionally anywhere, and in which years.
//     Without --register, the copy from last time (data/register/playing-years.csv) is used. Get a new register once a year.
//   data/status/rosters.txt    the 40-man rosters        npm run status:refresh gets fresh ones
//   data/status/retired.txt    announced retirements
//   data/status/articles.txt   single players checked by hand
//
// Active means he hasn't retired from professional baseball, signed or not. The evidence, strongest first:
//   1. he has died: retired        2. he is on a 40-man roster: active, with that club     3. his retirement was announced
//   4. checked by hand             5. he played professionally this season, anywhere: active, with no major league club
//   6. no professional game in the last two full seasons: retired         7. otherwise unknown. Nothing is guessed.
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseCsv } from './import-lahman.mjs';
import { plain } from './build-season.mjs';

const lines = (t) => t.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
export function parseRosters(text) {
  const out = []; for (const l of lines(text)) {
    if (l.startsWith('=')) { const [team, name, at] = l.slice(1).split('|').map((x) => x.trim()); out.push({ team, name, at, players: [], restricted: [] }); continue; }
    const r = l.startsWith('R:'); out.at(-1)[r ? 'restricted' : 'players'].push(...l.replace(/^R:/, '').split(';').map((x) => x.trim()).filter(Boolean));
  } return out;
}

// players: the game's list. people: register rows for major leaguers, keyed by the game's id.
export function buildStatus({ players, people, rosters, retired, articles, season }) {
  const lastYear = (p) => Math.max(...[...p.batting, ...p.pitching].map((r) => r.y)); const by = new Map(); const review = [];
  for (const p of players) for (const k of new Set([plain(p.name), plain(p.legalName.split(' ')[0] + p.legalName.split(' ').at(-1))])) by.set(k, [...(by.get(k) ?? []), p]);
  const pitches = (p) => p.primary === 'P' || p.primary === 'TWP';
  // A name on a list has to fit one man. Only recent players are considered, then the note in brackets decides.
  function find(entry, where) {
    const [, name, note] = entry.match(/^(.*?)(?: \((.*)\))?$/); const all = [...new Set(by.get(plain(name)) ?? [])].filter((p) => (people.get(p.id)?.pro ?? lastYear(p)) >= season - 3); let hit = all;
    if (hit.length > 1 && /born (\d{4})/.test(note ?? '')) hit = hit.filter((p) => p.born?.startsWith(note.match(/born (\d{4})/)[1]));
    if (hit.length > 1 && note) hit = hit.filter((p) => pitches(p) === /pitcher/.test(note));
    if (hit.length === 1) return hit[0];
    if (hit.length > 1) review.push(`${where}: ${entry} fits ${hit.map((p) => p.id).join(', ')}`); return null; // none: he hasn't played in the majors
  }
  const on = new Map(); const held = new Set(); const minor = [];
  for (const r of rosters) { for (const e of r.players) { const p = find(e, r.name); if (!p) { minor.push(`${r.name}: ${e}`); continue; } const had = on.get(p.id); if (had) review.push(`${p.name} is listed by ${had.name} and ${r.name}. The newer page is used.`); if (!had || r.at > had.at) on.set(p.id, r); } for (const e of r.restricted) { const p = find(e, r.name); if (p) held.add(p.id); } }
  const gone = new Set(); for (const e of retired) { const p = find(e.split('|')[0].trim(), 'retired list'); if (p) gone.add(p.id); else review.push(`retired list: ${e} not found`); }
  const hand = new Map(); for (const e of articles) { const [id, v] = e.split('|').map((x) => x.trim()); if (!['active', 'retired'].includes(v)) throw new Error(`articles.txt: ${e}`); hand.set(id, v); }
  const out = {}; const why = {}; const count = (k) => { why[k] = (why[k] ?? 0) + 1; };
  for (const p of players) {
    const r = people.get(p.id); const pro = Math.max(r?.pro ?? 0, lastYear(p)); const club = on.get(p.id); const set = (s, k, team = null) => { out[p.id] = { s, team, k }; count(k); };
    if (r?.died) set('retired', 'died');
    else if (club) { set('active', 'on a 40-man roster', club.team); if (gone.has(p.id)) review.push(`${p.name} is on a roster and on the retired list. The roster is used.`); }
    else if (gone.has(p.id)) set('retired', 'retirement announced');
    else if (hand.has(p.id)) set(hand.get(p.id), 'checked by hand', held.has(p.id) ? 'unstated' : null);
    else if (held.has(p.id)) set('active', 'restricted list', 'unstated');
    else if (pro >= season) set('active', `played professionally in ${season}`);
    else if (pro <= season - 2) set('retired', `no professional game since ${season - 2} or earlier`);
    else set('unknown', `last played in ${season - 1}`);
  }
  return { status: out, why, review, minor };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2); const register = args.includes('--register') ? args[args.indexOf('--register') + 1] : null; const saved = new URL('../data/register/playing-years.csv', import.meta.url); if (register ? !existsSync(register) : !existsSync(saved)) { console.error('Usage: node scripts/update-status.mjs --register <Chadwick register data folder> [--check]'); process.exit(1); }
  const root = new URL('../data/', import.meta.url); const read = (f) => readFileSync(new URL(f, root), 'utf8');
  const { players, meta } = JSON.parse(read('master/players.json')); const season = meta.seasons[1];
  // Register row for each player: by Baseball-Reference id, then by MLB id. Both are permanent.
  const people = new Map(); if (!register) for (const r of parseCsv(readFileSync(saved, 'utf8'))) people.set(r.id, { pro: +r.pro_last, died: r.died === '1' });
  else {
  const rows = readdirSync(register).filter((f) => /^people-/.test(f)).flatMap((f) => parseCsv(readFileSync(`${register}/${f}`, 'utf8'))).filter((r) => r.mlb_played_first); const bb = new Map(rows.filter((r) => r.key_bbref).map((r) => [r.key_bbref, r])); const mlb = new Map(rows.filter((r) => r.key_mlbam).map((r) => [+r.key_mlbam, r]));
  for (const p of players) { const r = (p.bbref && bb.get(p.bbref)) ?? mlb.get(p.mlbId); if (r) people.set(p.id, { pro: +r.pro_played_last || 0, mlb: +r.mlb_played_last || 0, died: !!r.death_year }); }
  if (!args.includes('--check')) writeFileSync(saved, `id,pro_last,died\n${[...people].map(([id, r]) => `${id},${r.pro},${r.died ? 1 : 0}`).join('\n')}\n`); // so rosters can be refreshed without the register
  }
  const rosters = parseRosters(read('status/rosters.txt')); if (rosters.length !== 30 || rosters.some((r) => r.players.length < 35 || r.players.length > 48)) { console.error(`rosters.txt should hold 30 clubs with about 40 players each. Found ${rosters.map((r) => `${r.name} ${r.players.length}`).join(', ')}. Nothing was changed.`); process.exit(1); }
  const { status, why, review, minor } = buildStatus({ players, people, rosters, retired: lines(read('status/retired.txt')), articles: existsSync(new URL('status/articles.txt', root)) ? lines(read('status/articles.txt')) : [], season });
  const unknown = players.filter((p) => status[p.id].s === 'unknown');
  console.log(why); console.log(`On rosters but not yet in the majors: ${minor.length}. Without a register row: ${players.length - people.size}.`); for (const r of review) console.log(`REVIEW ${r}`);
  if (unknown.length) console.log(`UNKNOWN ${unknown.length}: ${unknown.map((p) => `${p.name} (${p.id})`).join('; ')}`);
  if (args.includes('--minor')) console.log(minor.join('\n'));
  if (!args.includes('--check')) {
    const asOf = rosters.map((r) => r.at).sort().at(-1).slice(0, 10); 
    // Only recent players and anyone not retired are listed: a club, null for no major league club, "r" retired, "?" status unknown,
    // "+" active but his club can't be stated (restricted list). Everyone else finished long ago.
    const code = (x) => (x.s === 'unknown' ? '?' : x.s === 'retired' ? 'r' : x.team === 'unstated' ? '+' : x.team); const lastYear = (p) => Math.max(...[...p.batting, ...p.pitching].map((r) => r.y));
    const listed = Object.fromEntries(players.filter((p) => status[p.id].s !== 'retired' || lastYear(p) >= season - 1).map((p) => [p.id, code(status[p.id])]));
    writeFileSync(new URL('status.json', root), `${JSON.stringify({ asOf, season, source: 'Rosters and retirements from Wikipedia (CC BY-SA 4.0). Professional playing years from the Chadwick Baseball Bureau register.', players: listed }, null, 1)}\n`); console.log(`Wrote data/status.json, as of ${asOf}.`);
  }
}
