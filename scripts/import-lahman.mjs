// Imports the whole Lahman Baseball Database (CSV). First every table goes into the app's database as lahman_<table>, unchanged.
// Then the players are merged into the game's own list, in data/master/.
//   node scripts/import-lahman.mjs <folder with People.csv etc.> [--register <folder with Chadwick people-*.csv>] [--include-na] [--lahman-only] [--check]
//     [--db <SQLite file>] [--postgres <SQL file to write>]
// Safe to run again: players keep their ids, nothing is written unless every check passes, and --check never writes.
import { readFileSync, readdirSync, writeFileSync, mkdirSync, existsSync, renameSync } from 'node:fs';
import { countryOf } from '../core/places.js';
import { mergePlayers, validateDataset } from './merge-players.mjs';
import { matchIds, readRegister } from './match-mlb-ids.mjs';
import { withSeasons } from './build-season.mjs';
import { asObjects, inspect, parseRows, readRelease, storeMap, storeRelease, writePostgres } from './lahman-source.mjs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export function parseCsv(text) {
  const [head, ...body] = parseRows(text);
  return body.map((r) => Object.fromEntries(head.map((h, i) => [h.trim(), r[i] ?? ''])));
}
const num = (v) => (v === undefined || v === '' || v === 'NA' ? null : Number(v));
const MAJOR = new Set(['NL', 'AL', 'AA', 'UA', 'PL', 'FL', 'NNL', 'ECL', 'ANL', 'EWL', 'NSL', 'NN2', 'NAL', 'NN1']);
const NEGRO = new Set(['NNL', 'ECL', 'ANL', 'EWL', 'NSL', 'NN2', 'NAL', 'NN1', 'NA1']);
const AWARD = { 'Most Valuable Player': 'MVP', 'Cy Young Award': 'CY', 'Rookie of the Year': 'ROY', 'Rookie of the Year Award': 'ROY', 'Gold Glove': 'GG', 'Silver Slugger': 'SS', 'World Series MVP': 'WSMVP' };
const TWO_WORD = /(.+) ((?:Red|White|Blue|Brown|Black|Grey|Dark) \w+|Ruby Legs|(?:Elite|American|Lincoln|Royal|Bacharach|Columbia|Leland|Quaker|Mohawk) Giants|Lincoln Stars|Tate Stars|Cuban Stars|Colt \.45's|Devil Rays|Eastern Colored|(?:Forest|Elm) Citys|Mountain City|Turf Club|Outlaw Reds|Kelly's Killers|Ward's Wonders)$/;
// City and nickname, for clubs the team list doesn't have. Joint clubs get both cities, or both full names.
export function splitTeam(name) {
  const n = name.replace(/\s*\(.*?\)/, ''); const full = (x) => ({ cities: [], nicks: [plain(x)] });
  if (/^Cuban Stars /.test(n)) return [{ cities: [], nicks: [plain(n), 'cuban stars'] }];
  if (n === 'Hilldale Club') return [{ cities: [], nicks: ['hilldale', 'hilldale club'] }];
  if (/^(All Cubans|Stars of Cuba|Cuban (X )?Giants|Pollock's Cuban Stars)$/.test(n)) return [full(n)];
  const two = n.match(/^(.+?)\s*[/-]\s*([A-Z].*?)(?: (Crawfords|Buckeyes|Clowns|Stars))?$/);
  if (two && n.includes('/') && / (Grays|ABCs)$/.test(two[1])) return [two[1], n.slice(n.indexOf('/') + 1).trim()].flatMap(splitTeam);
  if (two && two[3]) return [{ cities: [plain(two[1]), plain(two[2])], nicks: [plain(two[3])] }];
  if (n.includes('/')) return [{ cities: n.split('/').map(plain), nicks: [plain(n)] }];
  const m = n.match(TWO_WORD); const w = n.split(' '); const city = plain(m ? m[1] : w.slice(0, -1).join(' '));
  return [{ cities: city ? [city] : [], nicks: [plain(m ? m[2] : w.at(-1))] }];
}
const day = (y, m, d) => (num(y) && num(m) && num(d) ? `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}` : null);
// Some releases write dates as 1985-04-09, others as 4/9/1985.
const iso = (v) => { if (/^\d{4}-\d\d-\d\d$/.test(v ?? '')) return v; const m = String(v ?? '').match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/); return m ? day(m[3], m[1], m[2]) : null; };
const letters = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\b(jr|sr)\b/g, '').replace(/[^a-z]/g, '');
// Counting stats whose league leaders can be worked out from the season files.
const LEADERS = { Batting: { HR: 'HR', RBI: 'RBI', SB: 'SB', H: 'H', R: 'R', '2B': '2B', '3B': '3B' }, Pitching: { W: 'W', SO: 'SO', SV: 'SV', SHO: 'SHO', CG: 'CG' } };
const plain = (s) => s.toLowerCase().replace(/['.]/g, '').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();

// The game's team id for each season and Lahman team id. Used by both importers.
function placeClubs(rows, teams, keepLg) {
  const extra = new Map(); const teamOf = new Map();
  for (const t of rows) {
    if (!keepLg(t.lgID)) continue;
    const y = +t.yearID; const key = `${y}|${t.teamID}`; const name = plain(t.name);
    // A team with no Lahman code in teams.json is matched by its full name alone.
    const known = teams.find((k) => (!k.lahman && k.eras.some((e) => y >= e.from && y <= e.to && e.nicks.some((n) => e.cities.some((c) => name === `${c} ${n}`))))) ?? teams.find((k) => k.lahman === t.franchID && k.eras.some((e) => y >= e.from && y <= e.to && e.nicks.some((n) => name.endsWith(n)) && [...e.cities, ...(e.withNick ?? [])].some((c) => name.startsWith(c))))
      // Same franchise under a name the list doesn't have: the Angels of Anaheim, the 1880s Browns, the 1943 Blue Jays.
      ?? teams.find((k) => k.lahman === t.franchID && k.eras.some((e) => y >= e.from && y <= e.to) && k.league.some((l) => l[0] === t.lgID && y >= l[1] && y <= l[2]));
    if (known) teamOf.set(key, known.id);
    else {
      const id = `lah-${t.franchID}`;
      if (!extra.has(id)) extra.set(id, { id, league: [], eras: [] });
      const x = extra.get(id);
      for (const v of splitTeam(t.name)) {
        const e = x.eras.find((o) => o.nicks[0] === v.nicks[0] && o.cities.join() === v.cities.join());
        if (e) { e.from = Math.min(e.from, y); e.to = Math.max(e.to, y); } else x.eras.push({ ...v, from: y, to: y });
      }
      const lg = NEGRO.has(t.lgID) ? 'Negro Leagues' : t.lgID; const l = x.league.find((v) => v[0] === lg && v[2] >= y - 1);
      if (l) l[2] = Math.max(l[2], y); else x.league.push([lg, y, y]);
      teamOf.set(key, id);
    }
  }
  return { extra, teamOf };
}
export const clubIds = (rows, teams) => placeClubs(rows, teams, (lg) => MAJOR.has(lg)).teamOf;

export function buildDataset({ table, teams, register = new Map(), includeNA = false, feats = null, hall = null, newer = [], refIds = new Map(), today = new Date().toLocaleDateString('en-CA') }) {
  const need = (n) => { const t = table(n); if (!t) throw new Error(`${n}.csv is missing from the Lahman folder.`); return t; };
  // The game counts the leagues MLB counts. Independent clubs (EAS, WES, IND, NAC, INT) stay in the source tables only.
  const keepLg = (lg) => MAJOR.has(lg) || (includeNA && lg === 'NA');

  // Teams: use the project's team list where franchise, year and name agree. Anything else becomes its own team, by name.
  const { extra, teamOf } = placeClubs(need('Teams'), teams, keepLg); const wsWinners = new Set(); const negroWinners = new Set();
  for (const t of need('Teams')) {
    if (!keepLg(t.lgID)) continue;
    const y = +t.yearID; const key = `${y}|${t.teamID}`;
    if (t.WSWin === 'Y' && y >= 1903) (NEGRO.has(t.lgID) ? negroWinners : wsWinners).add(key);
  }

  // How each club's season ended. P postseason, D division title, d half of the split 1981 division, L pennant, S World Series
  // appearance, W World Series title, n Negro World Series title. A letter is there only when the source says so.
  const teamYears = {}; const markTeam = (y, teamID, c) => { const id = teamOf.get(`${y}|${teamID}`); if (!id) return; const t = (teamYears[id] ??= {}); if (!(t[y] ?? '').includes(c)) t[y] = (t[y] ?? '') + c; };
  for (const t of need('Teams')) { if (t.DivWin === 'Y') markTeam(+t.yearID, t.teamID, 'D'); if (t.LgWin === 'Y') markTeam(+t.yearID, t.teamID, 'L'); }
  for (const t of table('TeamsHalf') ?? []) if (+t.yearID === 1981 && t.Rank === '1') markTeam(1981, t.teamID, 'd');
  for (const s of table('SeriesPost') ?? []) {
    const y = +s.yearID; for (const id of [s.teamIDwinner, s.teamIDloser]) { markTeam(y, id, 'P'); if (s.round === 'WS' && y >= 1903) markTeam(y, id, 'S'); }
    if (s.round === 'WS' && y >= 1903) markTeam(y, s.teamIDwinner, 'W'); if (s.round === 'NWS') markTeam(y, s.teamIDwinner, 'n');
  }

  const P = new Map();
  for (const r of need('People')) {
    if (!r.nameLast) continue;
    P.set(r.playerID, {
      id: `lah-${r.playerID}`, mlbId: register.get(r.playerID) ?? null, name: `${r.nameFirst} ${r.nameLast}`.trim(), legalName: `${r.nameGiven || r.nameFirst} ${r.nameLast}`.trim(),
      bats: { L: 'L', R: 'R', B: 'S', S: 'S' }[r.bats] ?? null, throws: { L: 'L', R: 'R', S: 'S' }[r.throws] ?? null, country: countryOf(r.birthCountry), birthState: r.birthState || undefined,
      primary: null, born: day(r.birthYear, r.birthMonth, r.birthDay), bbref: r.bbrefID || null, debutDate: iso(r.debut), finalDate: iso(r.finalGame), positions: {}, positionsComplete: true, awards: {}, awardsMaybe: {}, postseason: [], worldSeries: [], batting: [], pitching: [], pitchingCareer: null, _post: new Map(),
    });
  }
  // One row per player, season and team. A blank stays unknown.
  const fold = (list, r, fields) => {
    const t = teamOf.get(`${r.yearID}|${r.teamID}`) ?? `lah-${r.teamID}`; const y = +r.yearID;
    let row = list.find((x) => x.y === y && x.t === t);
    const v = Object.fromEntries(Object.entries(fields).map(([k, c]) => [k, num(r[c])]));
    if (!row) list.push({ y, t, ...v }); else for (const k of Object.keys(v)) row[k] = row[k] === null || v[k] === null ? null : row[k] + v[k];
  };
  for (const r of need('Batting')) if (keepLg(r.lgID)) { const p = P.get(r.playerID); if (p) fold(p.batting, r, { G: 'G', AB: 'AB', R: 'R', H: 'H', '2B': '2B', '3B': '3B', HR: 'HR', RBI: 'RBI', SB: 'SB', BB: 'BB' }); }
  for (const r of need('Pitching')) if (keepLg(r.lgID)) { const p = P.get(r.playerID); if (p) fold(p.pitching, r, { G: 'G', W: 'W', L: 'L', SV: 'SV', SO: 'SO', OUTS: 'IPouts', ER: 'ER', SHO: 'SHO', CG: 'CG', GS: 'GS' }); }

  // The first and last club, from the order of his stints in those seasons.
  const ends = new Map();
  for (const n of ['Batting', 'Pitching']) for (const r of need(n)) {
    if (!keepLg(r.lgID) || !P.has(r.playerID) || !num(r.stint)) continue;
    { const s = ((P.get(r.playerID)._seq ??= {})[+r.yearID] ??= {}); s[num(r.stint)] = teamOf.get(`${r.yearID}|${r.teamID}`) ?? `lah-${r.teamID}`; }
    const at = +r.yearID * 10 + num(r.stint); const t = teamOf.get(`${r.yearID}|${r.teamID}`) ?? `lah-${r.teamID}`;
    const e = ends.get(r.playerID) ?? { a: Infinity, z: -Infinity }; ends.set(r.playerID, e);
    if (at < e.a) { e.a = at; e.first = t; } if (at > e.z) { e.z = at; e.last = t; }
  }

  // League leaders by season. If any total that season is blank, nobody is ruled out.
  for (const [file, cols] of Object.entries(LEADERS)) for (const [stat, col] of Object.entries(cols)) {
    const by = new Map();
    for (const r of need(file)) {
      if (!keepLg(r.lgID) || !P.has(r.playerID)) continue;
      const k = `${r.yearID}|${r.lgID}`; if (!by.has(k)) by.set(k, { sum: new Map(), gap: false }); const g = by.get(k); const v = num(r[col]);
      if (v === null) g.gap = true; g.sum.set(r.playerID, (g.sum.get(r.playerID) ?? 0) + (v ?? 0));
    }
    for (const [k, g] of by) {
      const y = +k.split('|')[0]; const top = Math.max(...g.sum.values());
      for (const [id, v] of g.sum) { if (g.gap) ((P.get(id).ledMaybe ??= {})[stat] ??= []).push(y); else if (v === top && top > 0) ((P.get(id).led ??= {})[stat] ??= []).push(y); }
    }
  }

  const COLS = { P: 'G_p', C: 'G_c', '1B': 'G_1b', '2B': 'G_2b', '3B': 'G_3b', SS: 'G_ss', LF: 'G_lf', CF: 'G_cf', RF: 'G_rf', DH: 'G_dh' };
  const roster = new Map();
  for (const r of need('Appearances')) {
    const p = P.get(r.playerID); if (!p || !keepLg(r.lgID)) continue;
    { // games at each position, by season and club. A blank is unknown; positions with none are left out.
      const at = { y: +r.yearID, t: teamOf.get(`${r.yearID}|${r.teamID}`) ?? `lah-${r.teamID}` };
      for (const [k, c] of Object.entries(COLS)) { const g = num(r[c]); if (g) at[k] = g; else if (g === null && !(k === 'DH' && +r.yearID < 1973)) at[k] = null; }
      if ((num(r.G_of) ?? 0) > 0 && !['LF', 'CF', 'RF'].some((k) => at[k])) at.OF = num(r.G_of);
      (p.posBy ??= []).push(at);
    }
    for (const [k, c] of Object.entries(COLS)) { const g = num(r[c]); if (g) p.positions[k] = (p.positions[k] ?? 0) + g; }
    // Designated-hitter games by season. The position began in 1973; a blank after that is unknown, not zero.
    const dh = num(r.G_dh); p.dh ??= [];
    if (dh || (dh === null && +r.yearID >= 1973)) p.dh.push({ y: +r.yearID, t: teamOf.get(`${r.yearID}|${r.teamID}`) ?? `lah-${r.teamID}`, G: dh, GS: null });
    const split = (num(r.G_lf) ?? 0) + (num(r.G_cf) ?? 0) + (num(r.G_rf) ?? 0);
    if ((num(r.G_of) ?? 0) > 0 && split === 0) { p.positions.OF = (p.positions.OF ?? 0) + num(r.G_of); p.positionsComplete = false; }
    const k = `${r.yearID}|${r.teamID}`; if (wsWinners.has(k) || negroWinners.has(k)) { if (!roster.has(r.playerID)) roster.set(r.playerID, new Set()); roster.get(r.playerID).add(+r.yearID); }
  }

  const give = (p, a, y) => { p.awards[a] ??= []; if (!p.awards[a].includes(y)) p.awards[a].push(y); };
  const maybe = (p, a, y) => { p.awardsMaybe[a] ??= []; if (!p.awardsMaybe[a].includes(y)) p.awardsMaybe[a].push(y); };
  // Which league gave the award. It settles the club when he changed leagues that season.
  const league = (p, a, r) => { if (r.lgID === 'AL' || r.lgID === 'NL') ((p.awardLeagues ??= {})[a] ??= {})[+r.yearID] = r.lgID; };
  const lastYear = {};
  for (const r of need('AwardsPlayers')) { const a = AWARD[r.awardID]; const p = P.get(r.playerID); if (!a) continue; lastYear[a] = Math.max(lastYear[a] ?? 0, +r.yearID); if (p) { give(p, a, +r.yearID); league(p, a, r); } }
  for (const r of need('AllstarFull')) { const p = P.get(r.playerID); lastYear.AS = Math.max(lastYear.AS ?? 0, +r.yearID); if (!p) continue; if (r.lgID === 'AL' || r.lgID === 'NL') { give(p, 'AS', +r.yearID); league(p, 'AS', r); } else maybe(p, 'AS', +r.yearID); } // MLB's All-Star counts leave out the East-West games, so those are declined
  // Anyone inducted counts, as a player or for something else, because the question is only whether he is in.
  // A release can predate the latest election, so members the table doesn't mark yet are added from data/hall-of-fame.json and reported.
  const official = table('HallOfFame')?.filter((r) => r.inducted === 'Y').map((r) => [r.playerID ?? r.hofID, +r.yearID]);
  const listed = hall?.members.map(([id, , y]) => [id, y]) ?? []; const marked = new Set(official?.map(([id]) => id)); const hallAdded = official ? listed.filter(([id]) => !marked.has(id) && P.has(id)) : [];
  if (official?.some(([, y]) => !y)) throw new Error('HallOfFame has inductions without a year');
  const inducted = official ? [...official, ...hallAdded] : hall ? listed : need('HallOfFame');
  for (const [id, y] of inducted) { const p = P.get(id); if (p) give(p, 'HOF', y); }

  const post = (r) => {
    const p = P.get(r.playerID); if (!p) return null; const y = +r.yearID;
    const s = p._post.get(y) ?? { bat: 0, pit: 0, hr: 0 }; p.postPitch ??= { any: 0, WS: 0 }; p.wsHR ??= 0; p._post.set(y, s);
    if (r.round === 'WS') { if (y >= 1903) { if (!p.worldSeries.includes(y)) p.worldSeries.push(y); } else p._oldWS = true; }
    if (r.round === 'NWS') p._oldWS = true; // the Negro World Series: whether it counts here is open to interpretation
    if (wsWinners.has(`${y}|${r.teamID}`)) give(p, 'WS', y);
    const club = teamOf.get(`${y}|${r.teamID}`); if (club) (p._postTeam ??= {})[y] = club;
    return s;
  };
  for (const r of need('BattingPost')) { const s = post(r); if (s) { s.bat += num(r.G) ?? 0; const h = num(r.HR); s.hr = h === null || s.hr === null ? null : s.hr + h; if (r.round === 'WS' && +r.yearID >= 1903) { const p = P.get(r.playerID); p.wsHR = h === null || p.wsGap ? null : p.wsHR + h; if (h === null) p.wsGap = true; } } }
  for (const r of need('PitchingPost')) { const s = post(r); if (s) { s.pit += num(r.G) ?? 0; const p = P.get(r.playerID); p.postPitch.any += num(r.G) ?? 0; if (r.round === 'WS' && +r.yearID >= 1903) p.postPitch.WS += num(r.G) ?? 0; } }

  for (const p of P.values()) for (const m of [p.led, p.ledMaybe]) for (const l of Object.values(m ?? {})) l.sort((a, b) => a - b);
  const players = []; let first = 9999; let last = 0;
  for (const p of P.values()) for (const r of [...p.batting, ...p.pitching]) { first = Math.min(first, r.y); last = Math.max(last, r.y); }
  for (const [pid, p] of P) {
    const ys = [...new Set([...p.batting, ...p.pitching].map((r) => r.y))]; if (!ys.length) continue;
    const end = Math.max(...ys);
    p.primary = Object.entries(p.positions).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
    p.postseason = [...p._post].map(([y, s]) => [y, Math.max(s.bat, s.pit), s.hr]).sort((a, b) => a[0] - b[0]); p.worldSeries.sort((a, b) => a - b);
    // Before 1903 "World Series" meant something else, so that question stays open for those players.
    if (p._oldWS && !p.worldSeries.length) p.worldSeries = null;
    // On the champion's roster but no postseason game: the source can't say whether he was still there.
    for (const y of roster.get(pid) ?? []) if (!p.awards.WS?.includes(y)) maybe(p, 'WS', y);
    // Award files can lag the season files.
    for (const [a, y] of Object.entries(lastYear)) for (const s of ys) if (s > y) maybe(p, a, s);
    if (end >= last - 1) p.active = null; else { p.active = false; p.currentTeam = null; }
    const e = ends.get(pid); p.debutTeam = e?.first ?? null; p.finalTeam = e?.last ?? null;
    p.led ??= {}; p.ledMaybe ??= {}; p.feats = {}; p.postPitch ??= { any: 0, WS: 0 }; p.wsHR = p.wsGap ? null : p.wsHR ?? 0; delete p.wsGap;
    if (p.worldSeries === null) { p.postPitch.WS = null; p.wsHR = null; }
    // Named only when his regular season doesn't already settle it: he changed clubs that year, or appeared only in October.
    for (const [y, t] of Object.entries(p._postTeam ?? {})) { const c = new Set([...p.batting, ...p.pitching].filter((r) => r.y === +y).map((r) => r.t)); if (c.size !== 1 || !c.has(t)) (p.postTeam ??= {})[y] = t; }
    delete p._postTeam;
    // The order of his clubs in seasons he changed.
    for (const [y, s] of Object.entries(p._seq ?? {})) { const l = Object.keys(s).sort((a, b) => a - b).map((k) => s[k]); if (new Set(l).size > 1) (p.order ??= {})[y] = l; }
    delete p._seq;
    delete p._post; delete p._oldWS;
    players.push(p);
  }
  // A few Baseball-Reference ids are given to two men. Neither keeps it, so a link never opens the wrong player's page.
  const refs = new Map(); for (const p of players) if (p.bbref) refs.set(p.bbref, [...(refs.get(p.bbref) ?? []), p]); for (const l of refs.values()) if (l.length > 1) for (const p of l) p.bbref = null;
  const taken = new Set(players.map((p) => p.bbref).filter(Boolean)); for (const p of players) { const id = refIds.get(p.id.replace(/^lah-/, '')); if (!p.bbref && id && !taken.has(id)) { p.bbref = id; taken.add(id); } } // from the Chadwick register, by MLB id
  // Rare feats from the all-time lists. A list counts as complete only if every name on it, in the seasons loaded, is found once.
  const covered = []; const unmatched = [];
  const named = new Map(); for (const p of players) for (const k of new Set([letters(p.name), letters(p.legalName)])) named.set(k, [...(named.get(k) ?? []), p]);
  for (const f of feats ? ['PG', 'HR4', 'TCB', 'TCP'] : []) {
    let ok = true;
    for (const row of feats[f]) {
      const [n, year] = row.split('|'); const y = +year; if (y > last) continue;
      const hit = (named.get(letters(n)) ?? []).filter((p) => [...p.batting, ...p.pitching].some((r) => r.y === y));
      if (hit.length === 1) (hit[0].feats[f] ??= []).push(y); else { ok = false; unmatched.push(`${n} ${y}`); }
    }
    if (ok) covered.push(f);
  }
  return { hallAdded: hallAdded.map(([id, year]) => ({ playerID: id, name: P.get(id).name, year })),
    meta: { id: 'lahman', label: 'Lahman Baseball Database', isSample: false, noSuffixes: true, players: players.length, seasons: [first, last], source: `Lahman Baseball Database (SABR), sabr.org/lahman-database${!table('HallOfFame') ? '; Hall of Fame list from Wikipedia' : hallAdded.length ? '; newest Hall of Fame members from Wikipedia' : ''}${newer.map((s) => `; ${s.year} season from Retrosheet, its awards from Wikipedia`).join('')}`, lastUpdated: today,
      notice: 'Data from the Lahman Baseball Database, by Sean Lahman and SABR. Negro Leagues data licensed from Seamheads.com. Check the license that comes with your download.' + (newer.length ? ' The information used here for the newest season was obtained free of charge from and is copyrighted by Retrosheet. Interested parties may contact Retrosheet at "www.retrosheet.org".' : ''),
      coverageNote: `${includeNA ? 'Includes' : 'Leaves out'} the 1871 to 1875 National Association. Records run through the ${last} season${newer.length ? '.' : ', so a recent player\'s newer seasons and totals may be missing.'}`,
      stats: ['G', 'AB', 'R', 'H', '2B', '3B', 'HR', 'RBI', 'SB', 'BB', 'AVG', 'W', 'L', 'SV', 'SO', 'SHO', 'CG', 'IP', 'ERA', 'GS', 'GR'], dhStarts: false, positionsBySeason: true, teamYears: table('SeriesPost') ? [first, last] : null,
      led: Object.fromEntries(Object.values(LEADERS).flatMap((c) => Object.keys(c)).map((s) => [s, [first, last]])), feats: covered },
    teams: [...extra.values()], teamYears, players, unmatched,
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (existsSync('.env')) process.loadEnvFile('.env');
  const args = process.argv.slice(2); const opt = (n) => (args.includes(n) ? args[args.indexOf(n) + 1] : null); const check = args.includes('--check');
  const dir = args.find((a, i) => !a.startsWith('--') && !['--register', '--data', '--db', '--postgres'].includes(args[i - 1]));
  if (!dir || !existsSync(dir)) { console.error('Usage: node scripts/import-lahman.mjs <Lahman CSV folder> [--register <Chadwick register folder>] [--include-na] [--check] [--db <SQLite file>] [--postgres <SQL file to write>]'); process.exit(1); }
  const root = new URL('../data/', import.meta.url); const outDir = opt('--data') ? pathToFileURL(`${resolve(opt('--data'))}/`) : root; // tests use a temporary folder
  const dbFile = check ? ':memory:' : opt('--db') ?? (process.env.SQLITE_FILE || fileURLToPath(new URL('../var/baseball20.db', import.meta.url)));
  const read = (f, from = root, csv = false) => { if (!existsSync(new URL(f, from))) return null; const t = readFileSync(new URL(f, from), 'utf8'); return csv ? parseCsv(t) : JSON.parse(t); };

  // 1. Every table, as supplied.
  const release = readRelease(dir); const info = inspect(release); let stored;
  try { stored = storeRelease(dbFile, release, info); } catch (e) { console.error(`Nothing was saved. ${e.message}`); process.exit(1); }
  const source = { importedAt: new Date().toISOString(), database: check ? 'none (check only)' : dbFile, ...stored, failed: release.failed, notInThisDownload: release.missing, otherFiles: release.other, seasons: info.seasons, duplicates: info.duplicates, relationships: info.relationships };
  console.log(`TABLES (${stored.tables.length} imported, ${release.failed.length} not imported)`);
  for (const t of stored.tables) console.log(`  ${t.table.padEnd(20)} ${String(t.sourceRows).padStart(7)} rows in file ${String(t.importedRows).padStart(7)} imported  ${t.seasons[0] ? `${t.seasons[0]}-${t.seasons[1]}` : 'no seasons'}  ${t.columns.length} columns  ${t.status}`);
  for (const f of release.failed) console.log(`  NOT IMPORTED ${f.table} (${f.file}): ${f.reason}.`);
  if (release.missing.length) console.log(`Tables some releases have that this download doesn't: ${release.missing.join(', ')}.`);
  if (stored.keptFromEarlierRelease.length) console.log(`Kept from an earlier release: ${stored.keptFromEarlierRelease.join(', ')}.`);
  console.log(`Seasons: ${info.seasons[0]} to ${info.seasons[1]}. Every value was read back and compared with the file.`);
  console.log(`Repeated keys or rows (all kept): ${info.duplicates.length ? info.duplicates.map((d) => `${d.table} ${d.count} with ${d.kind}`).join('; ') : 'none'}.`);
  const loose = info.relationships.filter((r) => r.unmatchedIds); console.log(`Links checked: ${info.relationships.length}. Unmatched: ${loose.length ? loose.map((r) => `${r.from}.${r.column} to ${r.to}, ${r.unmatchedIds} ids in ${r.unmatchedRows} rows (${r.examples.join(', ')})`).join('; ') : 'none'}.`);
  if (!check) console.log(`Game tables: ${stored.appTables.length ? stored.appTables.map((t) => `${t.name} ${t.rows} rows, ${t.unchanged ? 'unchanged' : 'CHANGED'}`).join('; ') : 'none in this file yet'}.`);

  // 2. The game's player list.
  const cache = new Map(); const sourceTable = (n) => { if (!cache.has(n)) cache.set(n, asObjects(release.tables.get(n.toLowerCase())) ?? null); return cache.get(n); };
  // Seasons Retrosheet has published and Lahman hasn't. They are added here only, never to the source tables. See build-season.mjs.
  const seasonDir = new URL('season/', root); const files = existsSync(seasonDir) ? readdirSync(seasonDir).filter((f) => /^\d{4}\.json$/.test(f)) : [];
  const { table, added: newer } = args.includes('--lahman-only') ? { table: sourceTable, added: [] } : withSeasons(sourceTable, files.map((f) => JSON.parse(readFileSync(new URL(f, seasonDir), 'utf8'))));
  if (newer.length) console.log(`\nNEWER SEASONS\n${newer.map((s) => `${s.year}: ${Object.keys(s.last).length} players, ${s.tables.People.length} of them new. ${s.source}.`).join('\n')}`);
  // Lahman id to MLB id. It gives the headshots a permanent player id. See scripts/match-mlb-ids.mjs.
  const rd = opt('--register'); const register = rd ? matchIds(table('People'), readRegister(rd)).ids : new Map((read('register/mlb-ids.csv', root, true) ?? []).map((r) => [r.lahman_id, Number(r.key_mlbam)])); for (const s of newer) for (const [id, m] of Object.entries(s.mlb)) if (!register.has(id)) register.set(id, m);
  const saveDir = () => mkdirSync(new URL('master/', outDir), { recursive: true });
  // Write beside the old file, then swap, so a stopped import never leaves half a database.
  const save = (f, text) => { const tmp = new URL(`master/${f}.new`, outDir); writeFileSync(tmp, text); renameSync(tmp, new URL(`master/${f}`, outDir)); };
  const teams = read('teams.json'); const base = read('sample/players.json'); let lahman; let merged;
  try { lahman = buildDataset({ table, teams, register, feats: read('feats.json'), hall: read('hall-of-fame.json'), includeNA: args.includes('--include-na'), newer, refIds: new Map((read('register/bbref-ids.csv', root, true) ?? []).map((r) => [r.lahman_id, r.key_bbref])) }); merged = mergePlayers({ base, lahman, previous: read('master/players.json', outDir), idMap: read('master/id-map.json', outDir) ?? {} }); }
  catch (e) { if (!check) { saveDir(); save('source-report.json', `${JSON.stringify({ source }, null, 1)}\n`); } console.error(`\nThe tables above were ${check ? 'read' : 'saved'}, but the game's player list was not updated: ${e.message}`); process.exit(1); }
  const { dataset, idMap, report } = merged; const people = table('People'); const held = new Map(report.heldBack.map((h) => [h.lahmanId, h.reason]));
  const map = people.map((r) => { const m = idMap[r.playerID]; return m ? { playerID: r.playerID, appId: m.id, status: m.id === `lah-${r.playerID}` ? 'added' : 'matched', reason: m.how } : { playerID: r.playerID, appId: null, status: held.has(r.playerID) ? 'review' : 'source only', reason: held.get(r.playerID) ?? (r.nameLast ? 'no season in a league the game counts' : 'no last name') }; });
  report.people = Object.fromEntries(['matched', 'added', 'review', 'source only'].map((s) => [s, map.filter((m) => m.status === s).length]));
  report.source = source; report.hallOfFameAdded = lahman.hallAdded; report.problems = validateDataset(dataset, teams, { table, base }); const c = report.counts;
  console.log(`\nPLAYERS\nPeople in Lahman: ${people.length}. Matched to existing players: ${c.matched}. Added: ${c.added}. Need review: ${c.heldBack}. In the source tables only (managers, executives, the 1871-1875 National Association, independent clubs): ${report.people['source only']}.`);
  console.log(`Existing players not in Lahman, kept: ${c.keptWithoutLahman}. Total in the game: ${dataset.players.length}.`);
  console.log(`Differences between sources: ${report.conflicts.length} (the existing record is kept). Possible duplicate people inside Lahman: ${report.possibleDuplicates.length}. Impossible totals, treated as unknown: ${report.impossible.length}.`);
  if (lahman.hallAdded.length) console.log(`Hall of Fame members the table doesn't mark yet, added from data/hall-of-fame.json: ${lahman.hallAdded.map((h) => `${h.name} (${h.year})`).join(', ')}.`);
  if (lahman.unmatched.length) console.log(`Not matched by name, so questions about these feats are declined: ${lahman.unmatched.join(', ')}. Correct the spelling in data/feats.json and import again.`);
  if (!check) saveDir();
  if (report.problems.length) { if (!check) save('source-report.json', `${JSON.stringify({ source, problems: report.problems }, null, 1)}\n`); console.error(`\nThe game's player list was not updated. ${report.problems.length} checks failed:\n${report.problems.slice(0, 20).join('\n')}`); process.exit(1); }
  if (opt('--postgres')) { writePostgres(opt('--postgres'), release, map); console.log(`Wrote ${opt('--postgres')} for Postgres or Supabase.`); }
  if (check) { console.log('Check only: nothing was saved.'); process.exit(release.failed.length ? 1 : 0); }
  storeMap(dbFile, map);
  save('players.json', `{"meta":${JSON.stringify(dataset.meta)},\n"teams":${JSON.stringify(dataset.teams)},\n"teamYears":${JSON.stringify(dataset.teamYears)},\n"players":[\n${dataset.players.map((p) => JSON.stringify(p)).join(',\n')}\n]}\n`);
  save('id-map.json', `${JSON.stringify(idMap, null, 1)}\n`); save('import-report.json', `${JSON.stringify(report, null, 1)}\n`);
  console.log(`Saved ${stored.tables.length} source tables and lahman_player_map in the database, and players.json, id-map.json and import-report.json in data/master/. Restart the server to use them.`);
  if (release.failed.length) { console.error(`This was not a full import: ${release.failed.length} table(s) could not be read.`); process.exit(1); }
}
