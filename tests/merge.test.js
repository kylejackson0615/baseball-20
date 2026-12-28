// The Lahman merge, run on real players written out in Lahman's file layout. Their seasons come from this project's verified data,
// so every match and conflict here is known in advance. It is not the real Lahman download.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createCatalog } from '../core/catalog.js';
import { interpret } from '../core/interpreter.js';
import { evaluate } from '../core/evaluator.js';
import { matchName } from '../core/names.js';
import { ask, publicView } from '../core/engine.js';
import { pack, unpack } from '../core/pack.js';
import { matchReason, mergePlayers, validateDataset } from '../scripts/merge-players.mjs';

const json = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url)));
const sample = json('../data/sample/players.json'); const teams = json('../data/teams.json'); const extra = json('./fixtures/real-players.json').players;
const S = (name) => sample.players.find((p) => p.name === name);
const LAHMAN = { 'Babe Ruth': 'ruthba01', 'Hank Aaron': 'aaronha01', 'Ken Griffey Jr.': 'griffke02', 'Old Hoss Radbourn': 'radboch01', 'Dennis Eckersley': 'eckerde01', 'Rod Carew': 'carewro01', 'Honus Wagner': 'wagneho01', 'Mike Trout': 'troutmi01', 'Derek Jeter': 'jeterde01' };
const CODE = { USA: 'USA', 'Dominican Republic': 'D.R.', 'Puerto Rico': 'P.R.' };
const cols = { P: 'G_p', C: 'G_c', '1B': 'G_1b', '2B': 'G_2b', '3B': 'G_3b', SS: 'G_ss', LF: 'G_lf', CF: 'G_cf', RF: 'G_rf', DH: 'G_dh' };
const csv = (rows) => { const h = [...new Set(rows.flatMap((r) => Object.keys(r)))]; return `${h.join(',')}\n${rows.map((r) => h.map((k) => (r[k] == null ? '' : /[",]/.test(r[k]) ? `"${String(r[k]).replaceAll('"', '""')}"` : r[k])).join(',')).join('\n')}\n`; };
const cap = (s) => s.replace(/\b[a-z]/g, (c) => c.toUpperCase());

function lahmanFiles(change = () => {}) {
  const T = { People: [], Teams: [], Batting: [], Pitching: [], Appearances: [], AwardsPlayers: [], AllstarFull: [], HallOfFame: [], BattingPost: [], PitchingPost: [] }; const seen = new Set();
  const code = (t, y) => { const k = teams.find((x) => x.id === t); const id = k.lahman ?? k.id; if (!seen.has(`${y}${id}`)) { seen.add(`${y}${id}`); const e = k.eras.find((v) => y >= v.from && y <= v.to); T.Teams.push({ yearID: y, lgID: k.league.find((l) => y >= l[1] && y <= l[2])[0], teamID: id, franchID: id, name: cap(`${e.cities[0]} ${e.nicks[0]}`), WSWin: 'N' }); } return id; };
  const lg = (t, y) => teams.find((x) => x.id === t).league.find((l) => y >= l[1] && y <= l[2])[0];
  const put = (p, id, first, last, given) => {
    const [by, bm, bd] = (p.born ?? '').split('-'); T.People.push({ playerID: id, birthYear: by, birthMonth: bm && +bm, birthDay: bd && +bd, birthCountry: CODE[p.country] ?? p.country, nameFirst: first, nameLast: last, nameGiven: given, bats: p.bats === 'S' ? 'B' : p.bats, throws: p.throws, debut: p.debutDate, finalGame: p.finalDate, bbrefID: id });
    const stint = {}; const next = (y) => (stint[y] = (stint[y] ?? 0) + 1);
    for (const r of p.batting.filter((x) => x.y <= 2025)) { T.Batting.push({ playerID: id, yearID: r.y, stint: next(r.y), teamID: code(r.t, r.y), lgID: lg(r.t, r.y), G: r.G, AB: r.AB, R: r.R, H: r.H, '2B': r['2B'], '3B': r.AB == null ? null : 1, HR: r.HR, RBI: r.RBI, SB: r.SB, BB: r.AB == null ? null : 10 });
      const d = p.dh?.find((v) => v.y === r.y && v.t === r.t); T.Appearances.push({ yearID: r.y, teamID: code(r.t, r.y), lgID: lg(r.t, r.y), playerID: id, G_all: r.G, G_dh: r.y >= 1973 ? d?.G ?? 0 : null }); }
    for (const r of p.pitching.filter((x) => x.y <= 2025)) T.Pitching.push({ playerID: id, yearID: r.y, stint: 1, teamID: code(r.t, r.y), lgID: lg(r.t, r.y), W: r.W, L: r.L, G: r.G, GS: r.GS, CG: r.CG, SHO: r.SHO, SV: r.SV, IPouts: r.OUTS, ER: r.ER, SO: r.SO });
    const a = T.Appearances.find((v) => v.playerID === id); if (a) for (const [k, c] of Object.entries(cols)) if (k !== 'DH') a[c] = p.positions[k] ?? 0;
    for (const [aw, name] of [['MVP', 'Most Valuable Player'], ['CY', 'Cy Young Award'], ['ROY', 'Rookie of the Year'], ['GG', 'Gold Glove'], ['SS', 'Silver Slugger']]) for (const y of p.awards?.[aw] ?? []) if (y <= 2025) T.AwardsPlayers.push({ playerID: id, awardID: name, yearID: y });
    for (const y of p.awards?.AS ?? []) if (y <= 2025) T.AllstarFull.push({ playerID: id, yearID: y }); for (const y of p.awards?.HOF ?? []) T.HallOfFame.push({ playerID: id, yearID: y, inducted: 'Y', category: 'Player' });
  };
  for (const [name, id] of Object.entries(LAHMAN)) { const p = S(name); const given = p.legalName.split(' ').slice(0, -1).join(' ').replace(/ (Jr|Sr)$/, ''); const last = name.replace(' Jr.', '').split(' ').at(-1); put(p, id, id === 'radboch01' ? 'Charley' : name.split(' ')[0], last, id === 'griffke02' ? 'George Kenneth' : given); }
  const [ortiz, edgar, clemente] = extra; put(ortiz, 'ortizda01', 'David', 'Ortiz', 'David Americo'); put(edgar, 'martied01', 'Edgar', 'Martinez', 'Edgar'); put({ ...clemente, batting: [{ y: 1955, t: 'mlb-134' }], pitching: [] }, 'clemero01', 'Roberto', 'Clemente', 'Roberto');
  // Ken Griffey Sr.: the father, listed with no suffix, first season 1973.
  put({ born: '1950-04-10', country: 'USA', bats: 'L', throws: 'L', debutDate: '1973-08-25', positions: { RF: 1 }, batting: [{ y: 1973, t: 'mlb-113' }, { y: 1990, t: 'mlb-136' }], pitching: [], dh: [] }, 'griffke01', 'Ken', 'Griffey', 'George Kenneth');
  T.People.push({ playerID: 'nogames01', nameFirst: 'Walter', nameLast: 'Alston-Manager', nameGiven: 'Walter' }); for (const n of ['PitchingPost', 'BattingPost']) T[n].push({ yearID: 1916, round: 'WS', playerID: 'ruthba01', teamID: 'BOS', lgID: 'AL', G: 1, HR: 0 });
  change(T); return Object.fromEntries(Object.entries(T).map(([k, v]) => [k, csv(v)]));
}
const home = mkdtempSync(join(tmpdir(), 'b20-')); test.after(() => rmSync(home, { recursive: true, force: true }));
function run(files, out, ...more) { const dir = join(home, `in-${Math.random().toString(36).slice(2)}`); mkdirSync(dir); for (const [n, t] of Object.entries(files)) writeFileSync(join(dir, `${n}.csv`), t); const r = spawnSync(process.execPath, [new URL('../scripts/import-lahman.mjs', import.meta.url).pathname, dir, '--data', join(home, out), '--db', join(home, `${out}.db`), '--lahman-only', ...more], { encoding: 'utf8' }); return { ...r, text: r.stdout + r.stderr }; }
const saved = (out, f = 'players.json') => JSON.parse(readFileSync(join(home, out, 'master', f)));
const open = (d) => createCatalog({ dataset: d, teams, difficulty: json('../data/difficulty.json') });
const plain = (d) => ({ ...d, meta: { ...d.meta, lastUpdated: null } });

test('the import matches, adds and keeps players, with honest counts', () => {
  const r = run(lahmanFiles(), 'a'); assert.equal(r.status, 0, r.text); const d = saved('a'); const rep = saved('a', 'import-report.json'); const map = saved('a', 'id-map.json');
  assert.deepEqual(rep.counts, { existing: 48, lahmanPlayers: 13, matched: 9, added: 4, heldBack: 0, keptWithoutLahman: 39, keptFromEarlierImport: 0, total: 52 }); assert.deepEqual(rep.people, { matched: 9, added: 4, review: 0, 'source only': 1 }); assert.equal(d.players.length, 52); assert.deepEqual(rep.problems, []);
  for (const [name, id] of Object.entries(LAHMAN)) assert.equal(map[id].id, S(name).id, name); assert.equal(map.radboch01.id, S('Old Hoss Radbourn').id); // listed as Charley there
   assert.equal(map.griffke02.how, 'MLB id'); // his father has the same name
  assert.equal(map.griffke01.id, 'lah-griffke01'); assert.equal(map.ortizda01.id, 'lah-ortizda01');
  for (const p of sample.players) assert.ok(d.players.some((x) => x.id === p.id && x.name === p.name), p.name); assert.deepEqual(d.players.find((p) => p.name === 'Tony Gwynn').source, 'mlb'); assert.equal(d.players.find((p) => p.name === 'Babe Ruth').source, 'mlb+lahman'); assert.equal(d.players.find((p) => p.name === 'David Ortiz').source, 'lahman');
  assert.deepEqual(rep.conflicts.filter((c) => !/^led |^career/.test(c.field)), []); // the same facts from both sides, so nothing should differ
});

test('running it again changes nothing and adds no duplicates', () => {
  const before = saved('a'); const r = run(lahmanFiles(), 'a'); assert.equal(r.status, 0, r.text); assert.deepEqual(plain(saved('a')), plain(before)); assert.match(r.text, /Added: 4\./); assert.ok(saved('a', 'import-report.json').source.tables.every((t) => t.status === 'same as before'));
  // A later release that drops a player keeps him, under the same id.
  const less = run(lahmanFiles((T) => { for (const k of Object.keys(T)) T[k] = T[k].filter((x) => x.playerID !== 'ortizda01'); }), 'a'); assert.equal(less.status, 0, less.text); assert.ok(saved('a').players.some((p) => p.id === 'lah-ortizda01')); assert.equal(saved('a', 'import-report.json').counts.keptFromEarlierImport, 1); assert.equal(saved('a').players.length, 52);
});

test('Lahman fills gaps, and a disagreement is reported without changing the record', () => {
  const r = run(lahmanFiles((T) => { T.Batting.find((x) => x.playerID === 'aaronha01' && x.yearID === 1957).HR = 45; T.People.find((x) => x.playerID === 'carewro01').birthCountry = 'Panama'; }), 'b'); assert.equal(r.status, 0, r.text);
  const d = saved('b'); const c = saved('b', 'import-report.json').conflicts; const aaron = d.players.find((p) => p.name === 'Hank Aaron');
  assert.ok(c.some((x) => x.name === 'Hank Aaron' && x.field === 'batting 1957 HR' && x.kept === 44 && x.lahman === 45)); assert.equal(aaron.batting.find((x) => x.y === 1957).HR, 44); assert.ok(c.some((x) => x.name === 'Rod Carew' && x.field === 'country' && x.lahman === 'Panama')); assert.equal(d.players.find((p) => p.name === 'Rod Carew').country, 'Panama Canal Zone');
  assert.equal(S('Hank Aaron').batting[0].BB, undefined); assert.equal(aaron.batting[0].BB, 10); // walks weren't in the sample
  assert.ok(d.players.find((p) => p.name === 'Mike Trout').batting.some((x) => x.y === 2026)); // newer than Lahman, kept
});

test('unclear matches are held back and bad files are refused', () => {
  const ruth = S('Babe Ruth'); const twin = { ...structuredClone(ruth), id: 'lah-ruthba99', mlbId: null }; const first = { ...structuredClone(ruth), id: 'lah-ruthba01', mlbId: null };
  const l = { meta: { ...sample.meta, stats: sample.meta.stats }, teams: [], players: [first, twin] }; const m = mergePlayers({ base: sample, lahman: l }); assert.equal(m.report.counts.matched, 1); assert.equal(m.report.counts.added, 0); assert.equal(m.report.heldBack[0].lahmanId, 'ruthba99'); assert.equal(m.report.possibleDuplicates.length, 1);
  const p = (o) => ({ id: 'x', name: 'Bob Gibson', legalName: 'Bob Gibson', batting: [{ y: 1959, t: 'a' }], pitching: [], ...o }); assert.equal(matchReason(p({ born: '1935-11-09' }), p({ born: '1957-06-19' })), null); assert.equal(matchReason(p({ mlbId: 1 }), p({ mlbId: 2, born: '1935-11-09' })), null); assert.equal(matchReason(p({ name: 'José Ramírez', legalName: 'José Ramírez', born: '1992-09-17' }), p({ name: 'Jose Ramirez', legalName: 'Jose Enrique Ramirez', born: '1992-09-17' })), 'name and birth date');
  assert.equal(matchReason(p({ name: 'Ken Griffey Jr.', born: '1969-11-21' }), p({ name: 'Ken Griffey', born: '1950-04-10' })), null);
  const odd = run(lahmanFiles((T) => { Object.assign(T.Batting.find((x) => x.playerID === 'ortizda01'), { AB: 400, H: 500 }); }), 'odd'); assert.equal(odd.status, 0, odd.text); // one impossible season is unknown, not a failed import
  assert.equal(saved('odd', 'import-report.json').impossible[0].stat, 'H'); assert.equal(saved('odd').players.find((p) => p.name === 'David Ortiz').batting[0].H, null);
  const orphan = run(lahmanFiles((T) => { T.People = T.People.filter((x) => x.playerID !== 'jeterde01'); }), 'c'); assert.equal(orphan.status, 1); assert.match(orphan.text, /not in People/); assert.match(run(lahmanFiles(), 'chk', '--check').text, /nothing was saved/); assert.ok(!existsSync(join(home, 'chk'))); assert.ok(!existsSync(join(home, 'chk.db'))); assert.ok(!existsSync(join(home, 'c', 'master', 'players.json')));
  assert.ok(validateDataset({ meta: { players: 2 }, teams: [], players: [ruth, ruth] }, teams).some((x) => /Duplicate id/.test(x)));
});

test('names, new players and saved games all work on the merged database', () => {
  const d = saved('b'); const cat = open(d); const a = (t, name) => { const r = interpret(t, cat); assert.ok(r.ok, `${t}: ${r.message}`); return evaluate(r.query, cat.players.find((p) => p.name === name), cat); };
  assert.equal(matchName('davi dortiz', cat).status, 'suggest'); assert.deepEqual(matchName('davi dortiz', cat).options, ['David Ortiz']); assert.equal(matchName('David Ortiz', cat).id, 'lah-ortizda01'); assert.equal(matchName('David Americo Ortiz', cat).id, 'lah-ortizda01');
  assert.equal(matchName('Ken Griffey Jr.', cat).id, S('Ken Griffey Jr.').id); assert.equal(matchName('Ken Griffey Sr.', cat).id, 'lah-griffke01'); const both = matchName('Ken Griffey', cat); assert.equal(both.status, 'ambiguous'); assert.equal(both.options.length, 2); assert.equal(matchName('Ken Griffey (1989)', cat).id, S('Ken Griffey Jr.').id);
  assert.equal(a('Was he primarily a designated hitter?', 'David Ortiz'), 'yes'); assert.equal(a('Is he Dominican?', 'David Ortiz'), 'yes'); assert.equal(a('Did he play DH for the Mariners?', 'Edgar Martinez'), 'yes'); assert.equal(a('Did he ever start a game as a DH?', 'David Ortiz'), 'unknown'); // Lahman has no DH starts
  assert.equal(a('Is he Puerto Rican?', 'Roberto Clemente'), 'yes'); assert.equal(a('Was he primarily a reliever?', 'Dennis Eckersley'), 'yes'); assert.equal(a('Did he hit at least 700 home runs?', 'Hank Aaron'), 'yes'); assert.equal(a('Did he win a Cy Young?', 'Dennis Eckersley'), 'yes');
  // A game started before the import: same player id, same history, still playable.
  const g = { id: 'g', settings: { mode: 'classic', category: 'all', difficulty: 'easy', decade: null }, playerId: S('Derek Jeter').id, status: 'active', turns: 0, history: [], actions: {}, startedAt: 0, endedAt: null };
  ask(g, 'Yankees?', open(sample)); const before = structuredClone(g.history); assert.equal(ask(g, 'Is he American?', cat).answer, 'Yes'); assert.deepEqual(g.history[0], before[0]); assert.equal(g.turns, 2); assert.equal(publicView(g, cat).history.length, 2);
});

test('two sources that disagree on a birth date still give one player', () => {
  const r = run(lahmanFiles((T) => { T.People.find((x) => x.playerID === 'ruthba01').birthDay = 7; }), 'd'); assert.equal(r.status, 0, r.text); // as with Deacon White and Moonlight Graham in the real files
  const rep = saved('d', 'import-report.json'); assert.equal(rep.counts.matched, 9); assert.equal(rep.counts.added, 4); assert.equal(saved('d').players.filter((p) => p.name === 'Babe Ruth').length, 1); assert.ok(rep.conflicts.some((c) => c.name === 'Babe Ruth' && c.field === 'born'));
});

test('real Lahman quirks: independent clubs, East-West games, odd team names, no Hall of Fame file', () => {
  const r = run(lahmanFiles((T) => {
    delete T.HallOfFame; T.Teams.push({ yearID: 1916, lgID: 'WES', teamID: 'CSW', franchID: 'CSW', name: 'Cuban Stars West', WSWin: '' }, { yearID: 1943, lgID: 'NAL', teamID: 'MRS', franchID: 'MRS', name: 'Memphis Red Sox', WSWin: '' }, { yearID: 2010, lgID: 'AL', teamID: 'LAA', franchID: 'ANA', name: 'Los Angeles Angels of Anaheim', WSWin: 'N' }, { yearID: 1920, lgID: 'NNL', teamID: 'CSW', franchID: 'CSW', name: 'Cuban Stars West', WSWin: '' });
    const row = (playerID, yearID, teamID, lgID) => T.Batting.push({ playerID, yearID, stint: 1, teamID, lgID, G: 5, AB: 10, R: 0, H: 1, '2B': 0, '3B': 0, HR: 0, RBI: 0, SB: 0, BB: 0 });
    for (const [id, last] of [['onlyind01', 'Indy'], ['memphis01', 'Emphis'], ['angelan01', 'Halo'], ['cubanwe01', 'Westo']]) T.People.push({ playerID: id, nameFirst: 'Test', nameLast: last, nameGiven: 'Test', birthYear: 1900 });
    row('onlyind01', 1916, 'CSW', 'WES'); row('memphis01', 1943, 'MRS', 'NAL'); row('angelan01', 2010, 'LAA', 'AL'); row('cubanwe01', 1920, 'CSW', 'NNL'); T.AllstarFull.push({ playerID: 'memphis01', yearID: 1943, lgID: 'WES' });
  }), 'e'); assert.equal(r.status, 0, r.text);
  const cat = open(saved('e')); const a = (t, id) => { const x = interpret(t, cat); assert.ok(x.ok, `${t}: ${x.message}`); return evaluate(x.query, cat.byId.get(id), cat); };
  assert.ok(!cat.byId.has('lah-onlyind01')); assert.match(r.text, /source tables only.*: 2\./); // in the database, not in the game
  assert.equal(a('Did he play for the Red Sox?', 'lah-memphis01'), 'no'); assert.equal(a('Did he play for the Memphis Red Sox?', 'lah-memphis01'), 'yes'); assert.equal(a('Was he an All-Star?', 'lah-memphis01'), 'unknown'); assert.equal(a('Did he play for the Angels?', 'lah-angelan01'), 'yes'); assert.equal(a('Did he play for the Cuban Stars West?', 'lah-cubanwe01'), 'yes');
  assert.equal(a('Did he play in the NL West?', 'lah-cubanwe01'), 'no'); assert.equal(a('Is he in the Hall of Fame?', 'lah-ortizda01'), 'yes'); assert.equal(a('Is he in the Hall of Fame?', 'lah-memphis01'), 'no');
});

test('the packed preview file unpacks to exactly the same players', () => { const d = saved('a'); assert.deepEqual(unpack(JSON.parse(JSON.stringify(pack(d)))), { meta: d.meta, teams: d.teams, teamYears: d.teamYears, players: d.players }); assert.deepEqual(unpack(d), d); });

test('current status is declined for everyone, so newer facts never give a player away', () => {
  const d = saved('a'); const cat = open(d); const trout = d.players.find((p) => p.name === 'Mike Trout'); const last = d.meta.seasons[1]; assert.equal(last, 2025);
  assert.ok(trout.batting.some((r) => r.y === 2026)); assert.equal(trout.later.currentTeam, S('Mike Trout').currentTeam); // kept, not used
  for (const q of ['Did he play in 2026?', 'Was he an All-Star in 2026?', 'Did he play after 2025?']) { const r = interpret(q, cat); assert.equal(r.ok, false, q); assert.match(r.message, /stop at the 2025 season/); }
  for (const q of ['Is he active?', 'Is he retired?', 'Does he currently play for the Angels?']) assert.equal(evaluate(interpret(q, cat).query, trout, cat), 'unknown', q);
});

test('the Hall of Fame table is read whatever its capitals, and members newer than it are added and reported', () => {
  const r = run(lahmanFiles((T) => {
    T.HallOfFame = [{ playerID: 'ruthba01', yearid: 1936, inducted: 'Y', category: 'Player' }, { playerID: 'aaronha01', yearid: 1982, inducted: 'Y', category: 'Player' }, { playerID: 'troutmi01', yearid: 2026, inducted: 'N', category: 'Player' }];
    T.People.push({ playerID: 'beltrca01', nameFirst: 'Carlos', nameLast: 'Beltran', nameGiven: 'Carlos', birthYear: 1977 }); T.Batting.push({ playerID: 'beltrca01', yearID: 2006, stint: 1, teamID: 'NYN', lgID: 'NL', G: 140, AB: 510, R: 127, H: 140, HR: 41, RBI: 116, SB: 18, BB: 95 }); T.Teams.push({ yearID: 2006, lgID: 'NL', teamID: 'NYN', franchID: 'NYM', name: 'New York Mets', WSWin: 'N' });
  }), 'hof'); assert.equal(r.status, 0, r.text); const d = saved('hof'); const rep = saved('hof', 'import-report.json');
  assert.deepEqual(d.players.find((p) => p.id === 'lah-beltrca01').awards.HOF, [2026]); assert.ok(rep.hallOfFameAdded.some((h) => h.playerID === 'beltrca01')); assert.ok(d.players.every((p) => (p.awards.HOF ?? []).every((y) => Number.isInteger(y)))); assert.ok(!rep.conflicts.some((c) => c.name === 'Babe Ruth' && /HOF/.test(c.field)));
});
