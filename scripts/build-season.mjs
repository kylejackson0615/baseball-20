// Turns one season of Retrosheet game records into a small file the importer can add after Lahman's last season.
// Retrosheet comes out in December; Lahman follows months later. When Lahman catches up, its own rows are used and this file is ignored.
//
//   node scripts/build-season.mjs 2026 <retrosplits folder> <retrosheet folder> <Chadwick register data folder>
//     https://github.com/chadwickbureau/retrosplits   daybyday/playing-2026.csv and teams-2026.csv
//     https://github.com/chadwickbureau/retrosheet    reference/biofile0.csv
//     https://github.com/chadwickbureau/register      data/people-*.csv
// Awards and All-Stars come from data/season/awards-<year>.json, which is written by hand from the published lists.
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseCsv } from './import-lahman.mjs';

export const plain = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\b(jr|sr|ii|iii|iv)\b/g, '').replace(/[^a-z]/g, '');
// Lahman writes American states and Canadian provinces as codes. Retrosheet spells them out.
const CODES = 'Alabama AL,Alaska AK,Arizona AZ,Arkansas AR,California CA,Colorado CO,Connecticut CT,Delaware DE,District of Columbia DC,Florida FL,Georgia GA,Hawaii HI,Idaho ID,Illinois IL,Indiana IN,Iowa IA,Kansas KS,Kentucky KY,Louisiana LA,Maine ME,Maryland MD,Massachusetts MA,Michigan MI,Minnesota MN,Mississippi MS,Missouri MO,Montana MT,Nebraska NE,Nevada NV,New Hampshire NH,New Jersey NJ,New Mexico NM,New York NY,North Carolina NC,North Dakota ND,Ohio OH,Oklahoma OK,Oregon OR,Pennsylvania PA,Rhode Island RI,South Carolina SC,South Dakota SD,Tennessee TN,Texas TX,Utah UT,Vermont VT,Virginia VA,Washington WA,West Virginia WV,Wisconsin WI,Wyoming WY,Alberta AB,British Columbia BC,Manitoba MB,New Brunswick NB,Newfoundland NL,Nova Scotia NS,Ontario ON,Prince Edward Island PE,Quebec QC,Saskatchewan SK';
const stateCode = new Map(CODES.split(',').map((x) => [x.slice(0, -3), x.slice(-2)]));
const n = (v) => (v === '' || v === undefined ? 0 : Number(v));
const FIELD = { G_c: 'C', G_1b: '1B', G_2b: '2B', G_3b: '3B', G_ss: 'SS', G_lf: 'LF', G_cf: 'CF', G_rf: 'RF', G_of: 'OF' };
const BAT = { G: 'B_G', AB: 'B_AB', R: 'B_R', H: 'B_H', '2B': 'B_2B', '3B': 'B_3B', HR: 'B_HR', RBI: 'B_RBI', SB: 'B_SB', BB: 'B_BB', SO: 'B_SO' };
const PIT = { W: 'P_W', L: 'P_L', G: 'P_G', GS: 'P_GS', CG: 'P_CG', SHO: 'P_SHO', SV: 'P_SV', IPouts: 'P_OUT', H: 'P_H', ER: 'P_ER', HR: 'P_HR', BB: 'P_BB', SO: 'P_SO' };

// Game lines in, Lahman-shaped rows out. `ids` is Retrosheet id to Lahman id; `clubs` is Retrosheet club code to last year's Teams row.
export function seasonTables({ year, playing, teamGames, clubs, ids, people = [], awards = null, names = new Map() }) {
  const T = { People: people, Teams: [], Batting: [], Pitching: [], Appearances: [], BattingPost: [], PitchingPost: [], SeriesPost: [], AwardsPlayers: [], AllstarFull: [] }; const Y = String(year);
  const club = (code) => { const c = clubs.get(code); if (!c) throw new Error(`Unknown club code ${code}`); return c; };
  // A two-way player has two lines in a game he pitched and hit, so games are counted once per game, not per line.
  const games = new Set(); const first = (scope, r) => { const k = `${scope}|${r['game.key']}`; if (games.has(k)) return 0; games.add(k); return 1; };
  const add = (row, r, map, scope = null) => { for (const [k, c] of Object.entries(map)) row[k] = (row[k] ?? 0) + (scope && k === 'G' ? first(scope, r) : n(r[c])); };
  // Regular season. A new stint starts each time he changes clubs, in date order. The all-star game is left out.
  const byMan = new Map(); for (const r of playing) if (r['season.phase'] === 'R') { if (!byMan.has(r['person.key'])) byMan.set(r['person.key'], []); byMan.get(r['person.key']).push(r); }
  const last = new Map();
  for (const [key, list] of byMan) {
    const playerID = ids.get(key); if (!playerID) throw new Error(`No player id for ${key}`);
    list.sort((a, b) => a['appear.date'].localeCompare(b['appear.date']) || a['game.number'] - b['game.number']); last.set(playerID, list.at(-1)['appear.date']);
    let stint = 0; let now = null; let b; let p; const app = new Map();
    for (const r of list) {
      const c = club(r['team.key']);
      if (c.teamID !== now) { now = c.teamID; stint += 1; b = { playerID, yearID: Y, stint: String(stint), teamID: now, lgID: c.lgID }; p = { ...b }; T.Batting.push(b); }
      add(b, r, BAT, `bat|${playerID}`);
      if (n(r.P_G)) { if (!T.Pitching.includes(p)) T.Pitching.push(p); add(p, r, PIT); }
      if (!app.has(now)) { const a = { yearID: Y, teamID: now, lgID: c.lgID, playerID, G_all: 0, G_p: 0, G_dh: 0 }; app.set(now, a); T.Appearances.push(a); }
      const a = app.get(now); a.G_all += first(`all|${playerID}`, r); a.G_p += n(r.P_G); a.G_dh += n(r.B_G_DH); for (const [k, f] of Object.entries(FIELD)) a[k] = (a[k] ?? 0) + n(r[`F_${f}_G`]);
    }
  }
  // Clubs, division winners and the postseason, from the results.
  const won = new Map(); const series = new Map();
  for (const g of teamGames) {
    if (g['season.phase'] === 'R') { won.set(g['team.key'], (won.get(g['team.key']) ?? 0) + n(g.R_W)); continue; }
    if (!'FDLW'.includes(g['season.phase'])) continue;
    const k = `${g['season.phase']}|${[g['team.key'], g['opponent.key']].sort().join('|')}`; const s = series.get(k) ?? {}; s[g['team.key']] = (s[g['team.key']] ?? 0) + n(g.R_W); series.set(k, s);
  }
  const seen = {}; const roundOf = new Map();
  for (const [k, s] of [...series].sort(([a], [b]) => a.localeCompare(b))) {
    const [phase, a, b] = k.split('|'); const [w, l] = (s[a] ?? 0) > (s[b] ?? 0) ? [a, b] : [b, a]; const lg = club(w).lgID;
    const round = phase === 'W' ? 'WS' : phase === 'L' ? `${lg}CS` : `${lg}${phase === 'D' ? 'DS' : 'WC'}${(seen[lg + phase] = (seen[lg + phase] ?? 0) + 1)}`;
    roundOf.set(k, round); T.SeriesPost.push({ yearID: Y, round, teamIDwinner: club(w).teamID, lgIDwinner: lg, teamIDloser: club(l).teamID, lgIDloser: club(l).lgID, wins: s[w] ?? 0, losses: s[l] ?? 0, ties: 0 });
  }
  const champ = T.SeriesPost.find((s) => s.round === 'WS'); if (!champ) throw new Error(`The ${year} World Series is not in the files yet`);
  for (const [code, c] of clubs) {
    const rivals = [...clubs].filter(([, x]) => x.lgID === c.lgID && x.divID === c.divID).map(([k]) => won.get(k) ?? 0); const mine = won.get(code) ?? 0; const best = Math.max(...rivals); const div = `${c.lgID} ${c.divID}`;
    // Tied at the top: the tiebreaker isn't in the results, so the winner has to be named in the awards file.
    const tied = rivals.filter((x) => x === best).length > 1; const named = awards?.divisionWinners?.[div]; if (tied && !named) throw new Error(`The ${div} ended in a tie. Add "divisionWinners": { "${div}": "<club code>" } to the awards file.`);
    T.Teams.push({ yearID: Y, lgID: c.lgID, teamID: c.teamID, franchID: c.franchID, divID: c.divID, name: c.name, W: mine, DivWin: (tied ? named === c.teamID : mine === best) ? 'Y' : 'N', LgWin: [champ.teamIDwinner, champ.teamIDloser].includes(c.teamID) ? 'Y' : 'N', WSWin: champ.teamIDwinner === c.teamID ? 'Y' : 'N' });
  }
  const post = { bat: new Map(), pit: new Map() };
  for (const r of playing) {
    if (!'FDLW'.includes(r['season.phase'])) continue;
    const round = roundOf.get(`${r['season.phase']}|${[r['team.key'], r['opponent.key']].sort().join('|')}`); const c = club(r['team.key']); const playerID = ids.get(r['person.key']); if (!playerID) throw new Error(`No player id for ${r['person.key']}`); const k = `${playerID}|${round}`;
    const base = { yearID: Y, round, playerID, teamID: c.teamID, lgID: c.lgID };
    if (!post.bat.has(k)) { post.bat.set(k, { ...base }); T.BattingPost.push(post.bat.get(k)); } add(post.bat.get(k), r, BAT, `post|${playerID}`);
    if (n(r.P_G)) { if (!post.pit.has(k)) { post.pit.set(k, { ...base }); T.PitchingPost.push(post.pit.get(k)); } add(post.pit.get(k), r, PIT); }
  }
  if (awards) {
    // Winners are listed by name. Each has to fit exactly one man who played that season, or nothing is built.
    const who = (entry) => { const [name, code] = entry.split('|'); const hit = [...new Set((names.get(plain(name)) ?? []).filter((id) => !code || T.Batting.some((r) => r.playerID === id && r.teamID === code)))]; if (hit.length !== 1) throw new Error(`${entry}: ${hit.length} players of that name in ${year}`); return hit[0]; };
    for (const [awardID, by] of Object.entries(awards.awards)) for (const [lgID, l] of Object.entries(by)) for (const x of l) T.AwardsPlayers.push({ playerID: who(x), awardID, yearID: Y, lgID });
    for (const [lgID, l] of Object.entries(awards.allStars)) for (const x of l) T.AllstarFull.push({ playerID: who(x), yearID: Y, lgID });
  }
  return { tables: Object.fromEntries(Object.entries(T).map(([k, rows]) => [k, rows.map((r) => Object.fromEntries(Object.entries(r).map(([a, v]) => [a, String(v)])))])), last: Object.fromEntries(last) };
}

// The importer calls this. Rows for seasons Lahman doesn't have yet are added to its tables; Lahman's own files and rows stay as they are.
export function withSeasons(table, seasons) {
  const have = table('Batting').reduce((m, r) => Math.max(m, +r.yearID), 0); const use = seasons.filter((s) => s.year > have).sort((a, b) => a.year - b.year); if (!use.length) return { table, added: [] };
  const cache = new Map();
  return { added: use, table: (name) => {
    if (cache.has(name)) return cache.get(name); let rows = table(name); if (!rows) return rows;
    if (name === 'People') { const known = new Set(rows.map((r) => r.playerID)); const last = Object.assign({}, ...use.map((s) => s.last)); rows = rows.map((r) => (last[r.playerID] ? { ...r, finalGame: last[r.playerID] } : r)).concat(use.flatMap((s) => s.tables.People.filter((p) => !known.has(p.playerID)))); }
    else rows = rows.concat(use.flatMap((s) => s.tables[name] ?? []));
    cache.set(name, rows); return rows;
  } };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [year, splits, sheet, register] = process.argv.slice(2); if (!register) { console.error('Usage: node scripts/build-season.mjs <year> <retrosplits folder> <retrosheet folder> <register data folder>'); process.exit(1); }
  const root = new URL('../data/', import.meta.url); const csv = (f) => parseCsv(readFileSync(f, 'utf8')); const lahman = (f) => csv(new URL(`lahman/${f}.csv`, root));
  const playing = csv(`${splits}/daybyday/playing-${year}.csv`); const teamGames = csv(`${splits}/daybyday/teams-${year}.csv`); const people = lahman('People'); const teams = lahman('Teams'); const latest = Math.max(...teams.map((t) => +t.yearID));
  const clubs = new Map(teams.filter((t) => +t.yearID === latest).map((t) => [t.teamIDretro, t])); const ids = new Map(people.filter((p) => p.retroID).map((p) => [p.retroID, p.playerID])); 
  // Players new this season: Lahman uses Baseball-Reference's id for them, so the same man keeps one id when Lahman catches up.
  const reg = new Map(readdirSync(register).filter((f) => /^people-/.test(f)).flatMap((f) => csv(`${register}/${f}`)).filter((r) => r.key_retro).map((r) => [r.key_retro, r])); const bio = new Map(csv(`${sheet}/reference/biofile0.csv`).map((b) => [b.id, b]));
  const fresh = []; const mlb = {}; const problems = [];
  for (const key of new Set(playing.filter((r) => r['season.phase'] === 'R').map((r) => r['person.key']))) {
    if (ids.has(key)) continue; const r = reg.get(key); const b = bio.get(key); if (!r?.key_bbref || !b || !/^\d{8}$/.test(b.birthdate)) { problems.push(key); continue; }
    const old = people.find((p) => p.playerID === r.key_bbref); if (old && old.birthYear === r.birth_year) { ids.set(key, old.playerID); continue; } // known to Lahman without his Retrosheet id
    const id = old ? `${r.key_bbref}-${year}` : r.key_bbref; ids.set(key, id); // Lahman sometimes has another man under the same id
    const iso = (d) => `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}`; if (r.key_mlbam) mlb[id] = Number(r.key_mlbam);
    fresh.push({ playerID: id, birthYear: b.birthdate.slice(0, 4), birthMonth: String(+b.birthdate.slice(4, 6)), birthDay: String(+b.birthdate.slice(6)), birthCity: b.birthcity, birthState: stateCode.get(b.birthstate) ?? b.birthstate, birthCountry: b.birthcountry, nameFirst: r.name_first || b.usename, nameLast: `${r.name_last || b.lastname}`, nameGiven: b.fullname.replace(new RegExp(` ${b.lastname}$`), ''), bats: b.bats, throws: b.throws, debut: iso(b.debut_p), finalGame: iso(b.last_p), bbrefID: r.key_bbref, retroID: key });
  }
  if (problems.length) { console.error(`Not built. These players could not be identified: ${problems.join(', ')}`); process.exit(1); }
  const names = new Map(); const inYear = new Set(playing.map((r) => ids.get(r['person.key']))); for (const p of [...people, ...fresh]) if (inYear.has(p.playerID)) { const k = plain(p.nameFirst + p.nameLast); names.set(k, [...(names.get(k) ?? []), p.playerID]); }
  const af = new URL(`season/awards-${year}.json`, root); const out = seasonTables({ year: +year, playing, teamGames, clubs, ids, names, people: fresh, awards: existsSync(af) ? JSON.parse(readFileSync(af, 'utf8')) : null });
  const file = new URL(`season/${year}.json`, root); writeFileSync(file, `${JSON.stringify({ year: +year, source: `Retrosheet, December ${year} release, compiled by the Chadwick Baseball Bureau`, last: out.last, mlb, tables: out.tables })}\n`);
  console.log(`Wrote data/season/${year}.json: ${Object.keys(out.last).length} players, ${fresh.length} of them new. Champion: ${out.tables.SeriesPost.find((s) => s.round === 'WS').teamIDwinner}.`);
}
