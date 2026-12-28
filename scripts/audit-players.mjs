// Checks the game's players, clubs, leagues, levels and random selection against the original Lahman files. Changes nothing.
//   npm run audit                      reads data/lahman
//   npm run audit -- <CSV folder>
// Anything that needs a person to look at it is listed in var/audit-review.json. The exit code is 1 if a check fails.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadCatalog } from '../server/data.js';
import { LEVELS, TEAM_ERAS } from '../core/catalog.js';
import { brefUrl, newGame } from '../core/engine.js';
import { interpret } from '../core/interpreter.js';
import { evaluate } from '../core/evaluator.js';
import { parseCsv } from './import-lahman.mjs';
import { withSeasons } from './build-season.mjs';

const root = new URL('../', import.meta.url); const dir = resolve(process.argv[2] ?? new URL('data/lahman', root).pathname);
if (!existsSync(dir)) { console.error(`No Lahman files in ${dir}.`); process.exit(1); }
const files = new Map(readdirSync(dir).map((f) => [f.toLowerCase(), f])); const raw = new Map(); const lahman = (n) => { const k = n.toLowerCase(); if (!raw.has(k)) raw.set(k, parseCsv(readFileSync(`${dir}/${files.get(`${k}.csv`)}`, 'utf8'))); return raw.get(k); };
// Seasons newer than Lahman, from Retrosheet. Fielding isn't kept for those, and appearances cover it.
const newer = readdirSync(new URL('data/season/', root)).filter((f) => /^\d{4}\.json$/.test(f)).map((f) => JSON.parse(readFileSync(new URL(`data/season/${f}`, root), 'utf8'))); const both = withSeasons(lahman, newer).table; const NAME = { teams: 'Teams', appearances: 'Appearances', batting: 'Batting', pitching: 'Pitching', fielding: 'Fielding' }; const table = (n) => both(NAME[n]);
const cat = loadCatalog('master'); const idMap = JSON.parse(readFileSync(new URL('data/master/id-map.json', root), 'utf8')); const report = JSON.parse(readFileSync(new URL('data/master/import-report.json', root), 'utf8'));
let failed = 0; const check = (name, bad, note = '') => { if (bad.length) failed += 1; console.log(`${bad.length ? 'FAIL' : 'ok  '} ${name}${note ? `: ${note}` : ''}${bad.length ? `\n     ${bad.length} wrong, such as ${bad.slice(0, 5).join('; ')}` : ''}`); };

// 1. Everyone's real career, straight from the files: batting, pitching, fielding and appearances. AL and NL as printed there.
// The other leagues are counted too. Independent clubs and the 1871-1875 National Association are outside the game.
const COUNTED = new Set(['AL', 'NL', 'AA', 'UA', 'PL', 'FL', 'NNL', 'ECL', 'ANL', 'EWL', 'NSL', 'NN2', 'NAL', 'NN1']); const OWN = new Set(['AL', 'NL', 'AA', 'PL']);
const franchise = new Map(table('teams').map((t) => [`${t.yearID}|${t.teamID}`, t.franchID])); const career = new Map(); const outside = new Set();
for (const t of ['appearances', 'batting', 'pitching', 'fielding']) for (const r of table(t)) {
  if (!COUNTED.has(r.lgID)) { outside.add(r.playerID); continue; }
  if (!career.has(r.playerID)) career.set(r.playerID, new Map()); career.get(r.playerID).set(`${r.yearID}|${franchise.get(`${r.yearID}|${r.teamID}`)}|${r.teamID}`, r.lgID);
}
const player = new Map(Object.entries(idMap).map(([id, m]) => [id, cat.byId.get(m.id)]));
check('Every major leaguer in the files is in the game', [...career.keys()].filter((id) => !player.get(id)), `${career.size} players`);
const real = new Set([...career.keys()].map((id) => player.get(id))); check('Nobody in the game is missing from the files', cat.players.filter((p) => !real.has(p)).map((p) => p.name));
check('No player is in the game twice', cat.players.filter((p, i) => cat.byId.get(p.id) !== p).map((p) => p.id));

// 2. Clubs. Lahman's own franchise for each season against the game's club for that season. 1901-02 Baltimore is listed under
// the Yankees in Lahman, but that club never played as the Yankees, so the game keeps it apart.
const clubOf = new Map(); const mixed = []; const wrong = []; const leagues = []; const clubs = new Map();
for (const [id, seasons] of career) {
  const p = player.get(id); if (!p) continue; const mine = new Map(); for (const s of cat.stints(p)) mine.set(s.y, [...(mine.get(s.y) ?? []), s.t]);
  const theirs = new Map(); for (const [k, lg] of seasons) { const [y, f, t] = k.split('|'); const key = f === 'NYY' && +y < 1903 ? 'BLA' : f; if (!theirs.has(+y)) theirs.set(+y, new Map()); theirs.get(+y).set(key, { lg, t }); }
  clubs.set(p, { mine, theirs });
  for (const [y, fs] of theirs) { const own = [...new Set(mine.get(y) ?? [])]; if (own.length !== fs.size) wrong.push(`${p.name} ${y}`); if (fs.size === 1 && own.length === 1) { const f = [...fs.keys()][0]; const had = clubOf.get(f); if (!had) clubOf.set(f, new Set([own[0]])); else had.add(own[0]); } }
  for (const y of mine.keys()) if (!theirs.has(y) && y <= cat.meta.seasons[1]) wrong.push(`${p.name} ${y} is not in the files`);
}
let rows = 0; for (const [p, { mine, theirs }] of clubs) for (const [y, fs] of theirs) {
  rows += fs.size; const own = new Set(mine.get(y) ?? []); for (const [f, { lg }] of fs) { const ids = [...(clubOf.get(f) ?? [])].filter((i) => own.has(i)); if (ids.length !== 1) mixed.push(`${p.name} ${y} ${f}`); else if (OWN.has(lg) ? cat.leagueOf(ids[0], y) !== lg : ['AL', 'NL'].includes(cat.leagueOf(ids[0], y))) leagues.push(`${p.name} ${y} ${lg}`); }
}
// The 30 current franchises, written out by hand, so the comparison above can't simply agree with itself.
const CURRENT = { ANA: 108, ARI: 109, BAL: 110, BOS: 111, CHC: 112, CIN: 113, CLE: 114, COL: 115, DET: 116, HOU: 117, KCR: 118, LAD: 119, WSN: 120, NYM: 121, OAK: 133, PIT: 134, SDP: 135, SEA: 136, SFG: 137, STL: 138, TBD: 139, TEX: 140, TOR: 141, MIN: 142, PHI: 143, ATL: 144, CHW: 145, FLA: 146, NYY: 147, MIL: 158 };
for (const [f, id] of Object.entries(CURRENT)) if ([...(clubOf.get(f) ?? [])].join() !== `mlb-${id}`) mixed.push(`${f} is matched to ${[...(clubOf.get(f) ?? ['nothing'])].join(', ')}`);
if ((clubOf.get('BLA') ?? new Set()).has('mlb-147')) mixed.push('1901-02 Baltimore is counted as the Yankees');
check('Every season is with the right club', [...wrong, ...mixed], `${rows} player seasons, brief stays included`); check('Every season is in the right league', leagues);

// 3. The questions themselves, for every player.
const ask = (q) => { const r = interpret(q, cat); if (!r.ok) throw new Error(`${q}: ${r.message}`); return (p) => evaluate(r.query, p, cat); };
const sure = (p) => p.active === false || !cat.years(p).some((y) => y > cat.meta.seasons[1]);
for (const [lg, name] of [['AL', 'American'], ['NL', 'National']]) for (const q of [`Did he play in the ${lg}?`, `Did he play in the ${name} League?`, `${lg}?`, `Was he an ${name} Leaguer?`.replace('an N', 'a N')]) {
  const f = ask(q); check(q, [...clubs].filter(([p, { theirs }]) => sure(p) && f(p) !== ([...theirs.values()].some((m) => [...m.values()].some((x) => x.lg === lg)) ? 'yes' : 'no')).map(([p]) => p.name));
}
{ const f = ask('Did he play in both leagues?'); check('Did he play in both leagues?', [...clubs].filter(([p, { theirs }]) => { const l = new Set([...theirs.values()].flatMap((m) => [...m.values()].map((x) => x.lg))); return sure(p) && f(p) !== (l.has('AL') && l.has('NL') ? 'yes' : 'no'); }).map(([p]) => p.name)); }

// 4. Categories and levels.
const teamBad = []; const inTeams = new Map(cat.franchises.map((t) => [t.id, new Set()]));
for (const [p, { theirs }] of clubs) for (const fs of theirs.values()) for (const f of fs.keys()) for (const t of clubOf.get(f) ?? []) inTeams.get(t)?.add(p);
for (const t of cat.franchises) { const have = new Set(LEVELS.flatMap((difficulty) => cat.pool({ category: 'team', team: t.id, difficulty }))); const want = inTeams.get(t.id); for (const p of want) if (!have.has(p)) teamBad.push(`${p.name} is missing from ${t.label}`); for (const p of have) if (!want.has(p)) teamBad.push(`${p.name} is not a ${t.label} player`); }
check('Every team category holds exactly the players who played for it', teamBad.filter((x) => !cat.players.some((p) => !sure(p) && x.startsWith(p.name))), `${cat.franchises.length} teams`);
const hp = cat.players.filter((p) => !cat.isHitter(p) && !cat.isPitcher(p)); check('Every player is a hitter, a pitcher or both', hp.map((p) => p.name));

// 5. Selection. Each pool is walked end to end, so every player in it is shown to come up. Then games are played for real.
const eras = cat.franchises.filter((t) => t.current).flatMap((t) => TEAM_ERAS.map((decade) => ({ category: 'teamera', team: t.id, decade })));
// Every Team + Era, checked against the files with the four levels put together, so a level can't hide anyone.
{ const bad = []; for (const g of eras) { const have = new Set(LEVELS.flatMap((difficulty) => cat.pool({ ...g, difficulty }))); for (const [p, { theirs }] of clubs) { const real = [...theirs].some(([y, fs]) => y >= g.decade && y <= g.decade + 9 && [...fs.keys()].some((f) => clubOf.get(f)?.has(g.team))); if (real !== have.has(p)) bad.push(`${p.name} ${g.team} ${g.decade}`); } } check('Every Team + Era holds exactly the players who played for that team in those years', bad, `${eras.length} teams and eras`); }
{ const bad = []; for (const decade of cat.decades) { const have = new Set(LEVELS.flatMap((difficulty) => cat.pool({ category: 'era', decade, difficulty }))); for (const [p, { theirs }] of clubs) if ([...theirs.keys()].some((y) => y >= decade && y <= decade + 9) !== have.has(p)) bad.push(`${p.name} ${decade}`); } check('Every decade holds exactly the players who played in it', bad, `${cat.decades.length} decades`); }
const groups = [...eras, ...['all', 'hitters', 'pitchers'].map((category) => ({ category })), ...cat.decades.map((decade) => ({ category: 'era', decade })), ...cat.franchises.map((t) => ({ category: 'team', team: t.id }))];
// Levels, category by category. Written to var/level-audit.csv for reading through.
{ const split = []; const thin = []; const small = []; const empty = []; const csv = ['category,team,decade,players,easy,medium,hard,expert,note,easiest names']; const label = new Map(cat.franchises.map((t) => [t.id, t.label]));
  for (const g of groups) { const all = cat.pool(g); const by = LEVELS.map((difficulty) => cat.pool({ ...g, difficulty })); const name = [g.category, label.get(g.team), g.decade].filter(Boolean).join(' '); const n = by.map((l) => l.length);
    if (new Set(by.flat()).size !== all.length || by.flat().length !== all.length) split.push(name);
    const short = all.length && Math.min(...n) < 10; if (!all.length) empty.push(name); else if (all.length >= 40 && short) thin.push(name); else if (short) small.push(`${name} (${all.length} players: ${n.join(', ')})`); if (all.length >= 8 && Math.min(...n) < 2) thin.push(name);
    csv.push([g.category, `"${label.get(g.team) ?? ''}"`, g.decade ?? '', all.length, ...n, !all.length ? 'team did not exist yet' : short ? 'fewer than 40 players in all; everyone is included' : '', `"${by[0].slice(0, 12).map((p) => p.name).join('; ')}"`].join(',')); }
  check('In every category each player has exactly one level', split, `${groups.length} categories`); check('Every level has 10 or more players wherever the category has 40', thin); console.log(`     Fewer than 40 players in all, so shared evenly: ${small.join('; ')}.\n     Nobody to pick, because the team didn't exist yet: ${empty.length} (${empty.join('; ')}).`);
  mkdirSync(new URL('var/', root), { recursive: true }); writeFileSync(new URL('var/level-audit.csv', root), `${csv.join('\n')}\n`); }
const never = []; const strays = []; const repeats = []; let pools = 0; let games = 0;
for (const g of groups) for (const difficulty of LEVELS) {
  const s = { ...g, difficulty }; const pool = cat.pool(s); if (!pool.length) continue; pools += 1; const fixed = { pool: () => pool }; const name = JSON.stringify(s);
  const got = new Set(pool.map((_, i) => newGame(s, fixed, { id: 'x', random: () => (i + 0.5) / pool.length }).game.playerId)); if (got.size !== pool.length) never.push(name);
  const ids = new Set(pool.map((p) => p.id)); const recent = []; const rest = Math.min(200, Math.floor(pool.length / 2));
  for (let i = 0; i < 400; i++) { const id = newGame(s, fixed, { id: 'x', recent: recent.slice(0, 200) }).game.playerId; games += 1; if (!ids.has(id)) strays.push(name); if (recent.slice(0, rest).includes(id)) repeats.push(name); recent.unshift(id); }
}
check('Every eligible player can be picked', never, `${pools} combinations of category and level`); check('No game picks someone from outside its category or level', strays, `${games} random games`); check('Nobody comes back while half the pool is still waiting', repeats);
{ const pool = cat.pool({ category: 'all', difficulty: 'easy' }); const n = new Map(pool.map((p) => [p.id, 0])); const each = 1000; for (let i = 0; i < pool.length * each; i++) { const id = newGame({}, { pool: () => pool }, { id: 'x' }).game.playerId; n.set(id, n.get(id) + 1); }
  const chi = [...n.values()].reduce((a, v) => a + (v - each) ** 2 / each, 0); const df = pool.length - 1; const z = (chi - df) / Math.sqrt(2 * df); check('The draw is even', Math.abs(z) < 5 ? [] : [`z = ${z.toFixed(1)}`], `Easy, ${pool.length * each} draws, picked ${Math.min(...n.values())} to ${Math.max(...n.values())} times each, ${each} expected`); }

// 6. Active, retired and current team, for everyone.
{ const [active, retired, team] = ['Is he active?', 'Is he retired?', 'Is he currently on a team?'].map(ask); const mixed = []; const open = []; for (const p of cat.players) { const [a, r, t] = [active(p), retired(p), team(p)]; if ([a, r, t].includes('unknown')) open.push(p.name); if (a !== 'unknown' && (a === r || (r === 'yes' && t !== 'no') || (t === 'yes' && a !== 'yes'))) mixed.push(p.name); }
  check('Active, retired and on a team never contradict each other', mixed); console.log(`     As of ${cat.statusInfo?.asOf ?? 'no status file'}: ${cat.players.filter((p) => p.active && p.currentTeam).length} on a team, ${cat.players.filter((p) => p.active && !p.currentTeam).length} active without one. Not confirmed: ${open.join(', ') || 'none'}.`);
  const links = cat.players.map(brefUrl).filter(Boolean); check('No two players share a Baseball-Reference page', links.filter((u, i) => links.indexOf(u) !== i), `${links.length} pages, ${cat.players.length - links.length} players without one on file`); }

// 7. For a person to look at. Nothing here is guessed or changed.
const bare = cat.players.filter((p) => !p.name.includes(' ')); const noBirth = cat.players.filter((p) => !p.born);
const review = { differencesBetweenSources: report.conflicts, possibleDuplicates: report.possibleDuplicates, heldBack: report.heldBack, onlyALastName: bare.map((p) => ({ id: p.id, name: p.name, seasons: cat.years(p) })), noBirthDate: noBirth.map((p) => ({ id: p.id, name: p.name })), outsideTheGame: [...outside].filter((id) => !career.has(id)) };
mkdirSync(new URL('var/', root), { recursive: true }); writeFileSync(new URL('var/audit-review.json', root), `${JSON.stringify(review, null, 1)}\n`);
console.log(`\nTo review, in var/audit-review.json: ${review.differencesBetweenSources.length} differences between sources, ${review.possibleDuplicates.length} possible duplicates, ${review.onlyALastName.length} players known only by a last name, ${review.noBirthDate.length} with no birth date, ${review.outsideTheGame.length} people left out (National Association or independent clubs only).`);
console.log(failed ? `${failed} checks failed.` : 'All checks passed.'); process.exit(failed ? 1 : 0);
