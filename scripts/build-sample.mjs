// Turns data/sample/source-*.txt into data/sample/players.json and refuses to write it
// unless every season row adds up to the official career totals.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const dir = fileURLToPath(new URL('../data/sample/', import.meta.url));
const read = (f) => readFileSync(dir + f, 'utf8').split('\n').filter((l) => l && !l.startsWith('#'));
const num = (x) => (x === '-' ? null : Number(x));
const outs = (ip) => { const [w, f = '0'] = String(ip).split('.'); return Number(w) * 3 + Number(f); };
const problems = [];

function rows(file) {
  const out = {};
  let cur;
  for (const line of read(file)) {
    if (line[0] === '@') { cur = out[line.slice(1)] = { rows: [], career: null }; continue; }
    const f = line.trim().split(/\s+/);
    if (f[0] === 'C') cur.career = f.slice(1); else cur.rows.push(f);
  }
  return out;
}

const BAT = ['G', 'AB', 'R', 'H', '2B', 'HR', 'RBI', 'SB'];
const PIT = ['G', 'W', 'L', 'SV', 'SO', 'OUTS', 'ER'];
const bat = rows('source-bat.txt');
const pit = rows('source-pit.txt');

function check(id, kind, block, keys, convert) {
  if (!block.career || !block.rows.length) return;
  keys.forEach((k, i) => {
    const want = convert(k, block.career[i]);
    if (want === null) return;
    const got = block.rows.reduce((s, r) => s + (convert(k, r[i + 2]) ?? 0), 0);
    if (got !== want) problems.push(`${id} ${kind} ${k}: rows add to ${got}, career total is ${want}`);
  });
}
const conv = (k, v) => (k === 'OUTS' ? outs(v) : num(v));

const players = [];
let p;
for (const line of read('source-bio.txt')) {
  const tag = line.split(' ')[0];
  const rest = line.slice(tag.length + 1).trim();
  if (tag === 'P') {
    const [id, name, legal, bats, throws, country, primary] = rest.split('|').map((s) => s.trim());
    p = {
      id: `mlb-${id}`, mlbId: Number(id), name, legalName: legal, bats, throws, country, primary,
      positions: {}, positionsComplete: true, awards: {}, postseason: [], worldSeries: [],
      currentTeam: null, active: false, namesakes: [], batting: [], pitching: [], pitchingCareer: null,
    };
    players.push(p);
  } else if (tag === 'F' || tag === 'F+') {
    p.positionsComplete = tag === 'F';
    for (const m of rest.matchAll(/(1B|2B|3B|SS|LF|CF|RF|DH|C|P)(\d+)(?=\s|$)/g)) p.positions[m[1]] = Number(m[2]);
  } else if (tag === 'A') {
    for (const tok of rest.split(' ')) {
      const m = tok.match(/^([A-Z]+)([\d,]+)$/);
      p.awards[m[1]] = m[2].split(',').map(Number);
    }
  } else if (tag === 'S') {
    p.postseason = rest === '?' ? null : rest.split(' ').map((t) => t.split(':').map(Number));
    if (rest === '?') p.worldSeries = null;
  } else if (tag === 'W') p.worldSeries = rest.split(' ').map(Number);
  else if (tag === 'T') { p.active = true; p.currentTeam = rest === '0' ? null : `mlb-${rest}`; }
  else if (tag === 'N') p.namesakes = rest.split(';').map((s) => { const [n, y] = s.split(','); return { name: n.trim(), debut: Number(y) }; });
}

for (const pl of players) {
  const id = String(pl.mlbId);
  const b = bat[id]; const t = pit[id];
  if (!b) problems.push(`${id} has no batting block`);
  else {
    check(id, 'batting', b, BAT, conv);
    pl.batting = b.rows.map((r) => ({ y: +r[0], t: `mlb-${r[1]}`, ...Object.fromEntries(BAT.map((k, i) => [k, conv(k, r[i + 2])])) }));
  }
  if (t) {
    check(id, 'pitching', t, PIT, conv);
    pl.pitching = t.rows.map((r) => ({ y: +r[0], t: `mlb-${r[1]}`, ...Object.fromEntries(PIT.map((k, i) => [k, conv(k, r[i + 2])])) }));
    if (!t.rows.length) pl.pitchingCareer = Object.fromEntries(PIT.map((k, i) => [k, conv(k, t.career[i])]));
  }
  if (!!t !== !!pl.positions.P) problems.push(`${id} pitching lines and pitching games disagree`);
  const years = new Set([...pl.batting, ...pl.pitching].map((r) => r.y));
  for (const y of [...(pl.postseason ?? []).map((s) => s[0]), ...(pl.worldSeries ?? [])])
    if (!years.has(y)) problems.push(`${id} postseason year ${y} has no regular season`);
  for (const y of pl.worldSeries ?? []) if (!pl.postseason.some((s) => s[0] === y)) problems.push(`${id} World Series ${y} not in postseason`);
}

// Extra facts: dates, shutouts, complete games, postseason pitching, league leaders and rare feats.
const byId = new Map(players.map((x) => [String(x.mlbId), x])); const seenExtra = new Set();
const feats = JSON.parse(readFileSync(new URL('../data/feats.json', import.meta.url), 'utf8'));
const years = (s) => s.split(',').filter(Boolean);
let q; let qTotals;
for (const line of read('source-extra.txt')) {
  if (line[0] === '@') { q = byId.get(line.slice(1)); seenExtra.add(line.slice(1)); qTotals = null; Object.assign(q, { born: null, debutDate: null, finalDate: null, postPitch: null, wsHR: null, led: {}, ledMaybe: {}, feats: {}, featsMaybe: {} }); continue; }
  const [tag, ...rest] = line.split(' ');
  if (tag === 'B') [q.born, q.debutDate, q.finalDate] = rest.map((d) => (d === '-' ? null : d));
  else if (tag === 'Q') {
    qTotals = [0, 0];
    if (rest.length !== q.pitching.length) problems.push(`${q.name}: ${rest.length} shutout rows for ${q.pitching.length} pitching rows`);
    for (const e of rest) {
      const [y, t, sho, cg] = e.split(':').map(Number); const row = q.pitching.find((r) => r.y === y && r.t === `mlb-${t}`);
      if (!row) { problems.push(`${q.name}: no pitching row for ${y} ${t}`); continue; }
      row.SHO = sho; row.CG = cg; qTotals[0] += sho; qTotals[1] += cg;
    }
  } else if (tag === 'C') { if (!qTotals || qTotals[0] !== +rest[0] || qTotals[1] !== +rest[1]) problems.push(`${q.name}: shutouts and complete games add to ${qTotals}, career total is ${rest}`); }
  else if (tag === 'K') {
    const [any, ws, hr] = rest.map(num); q.postPitch = { any, WS: ws }; q.wsHR = hr;
    if (ws > any || (ws > 0 && !q.worldSeries?.length)) problems.push(`${q.name}: World Series pitching doesn't match his World Series years`);
    if (hr > (q.postseason ?? []).reduce((a, s) => a + s[2], 0)) problems.push(`${q.name}: more World Series than postseason home runs`);
  } else if (tag === 'L') for (const e of rest) {
    const [, stat, list] = e.match(/^([A-Z]+?)(1.*|2.*)$/);
    for (const y of years(list)) ((y.endsWith('?') ? q.ledMaybe : q.led)[stat] ??= []).push(parseInt(y, 10));
  } else if (tag === 'N' || tag === 'Y') for (const y of years(rest[0])) ((y.endsWith('?') ? q.featsMaybe : q.feats)[tag === 'N' ? 'NOH' : 'CYC'] ??= []).push(parseInt(y, 10));
}
for (const x of players) {
  if (!seenExtra.has(String(x.mlbId))) problems.push(`${x.name} has no extra facts`);
  const played = new Set([...x.batting, ...x.pitching].map((r) => r.y));
  for (const f of ['PG', 'HR4', 'TCB', 'TCP']) for (const e of feats[f]) { const [n, y] = e.split('|'); if (n === x.name) (x.feats[f] ??= []).push(+y); }
  for (const list of [x.led, x.ledMaybe, x.feats, x.featsMaybe]) for (const [k, ys] of Object.entries(list)) for (const y of ys) if (!played.has(y)) problems.push(`${x.name}: ${k} ${y} is not a season he played`);
  for (const y of x.feats.PG ?? []) if (!x.feats.NOH?.includes(y)) problems.push(`${x.name}: perfect game ${y} is missing from his no-hitters`);
}

// Starts and designated-hitter games. Every pitcher needs a career starts line, and every DH total has to match.
for (const x of players) x.dh = [];
const withStarts = new Set();
for (const line of read('source-roles.txt')) {
  if (line[0] === '@') { q = byId.get(line.slice(1)); if (!q) problems.push(`No player ${line}`); continue; }
  const [tag, ...rest] = line.split(' ');
  if (tag === 'G') {
    if (rest.length !== q.pitching.length) problems.push(`${q.name}: ${rest.length} starts for ${q.pitching.length} pitching rows`);
    q.pitching.forEach((r, i) => { r.GS = +rest[i]; if (!(r.GS >= 0 && r.GS <= r.G)) problems.push(`${q.name} ${r.y}: ${rest[i]} starts in ${r.G} games`); });
  } else if (tag === 'T') {
    withStarts.add(q.id); if (q.pitchingCareer) q.pitchingCareer.GS = +rest[0];
    else if (q.pitching.reduce((a, r) => a + r.GS, 0) !== +rest[0]) problems.push(`${q.name}: starts don't add to ${rest[0]}`);
  } else if (tag === 'D') for (const e of rest) {
    const [y, t, G, GS] = e.split(':').map(Number); q.dh.push({ y, t: `mlb-${t}`, G, GS });
    if (!q.batting.some((r) => r.y === y && r.t === `mlb-${t}` && r.G >= G)) problems.push(`${q.name}: ${G} DH games in ${y} don't fit his season`);
  }
}
for (const x of players) {
  if ((x.pitching.length || x.pitchingCareer) && !withStarts.has(x.id)) problems.push(`${x.name} has no starts line`);
  if (x.dh.reduce((a, r) => a + r.G, 0) !== (x.positions.DH ?? 0)) problems.push(`${x.name}: DH games add to ${x.dh.reduce((a, r) => a + r.G, 0)}, not ${x.positions.DH ?? 0}`);
}

if (problems.length) { console.error(problems.join('\n')); process.exit(1); }

const data = {
  meta: {
    id: 'sample', label: 'Verified sample', isSample: true, players: players.length,
    seasons: [Math.min(...players.flatMap((x) => x.batting.map((r) => r.y))), Math.max(...players.flatMap((x) => x.batting.map((r) => r.y)))],
    source: 'MLB Stats API (statsapi.mlb.com)', lastUpdated: '2026-12-25',
    notice: 'Player facts from the MLB Stats API, copyright MLB Advanced Media, L.P. Individual, non-commercial, non-bulk use only.',
    stats: ['G', 'AB', 'R', 'H', '2B', 'HR', 'RBI', 'SB', 'AVG', 'W', 'L', 'SV', 'SO', 'SHO', 'CG', 'IP', 'ERA', 'GS', 'GR'],
    dhStarts: true,
    // League leaders: first and last season each list covers.
    led: { HR: [1876, 2026], AVG: [1876, 2026], SB: [1886, 2026], SO: [1876, 2025] },
    feats: ['PG', 'NOH', 'CYC', 'HR4', 'TCB', 'TCP'],
  },
  teams: [],
  players,
};
// Hand-set levels for the starter set. With the full database, levels are worked out inside each category instead (core/levels.js).
const levels = JSON.parse(readFileSync(dir + 'difficulty.json', 'utf8')); for (const x of players) x.difficulty = levels[x.id];
writeFileSync(dir + 'players.json', '{"meta":' + JSON.stringify(data.meta) + ',\n"teams":[],\n"players":[\n' + players.map((x) => JSON.stringify(x)).join(',\n') + '\n]}\n');
console.log(`OK: ${players.length} players, ${players.reduce((s, x) => s + x.batting.length + x.pitching.length, 0)} season rows, all totals match.`);
