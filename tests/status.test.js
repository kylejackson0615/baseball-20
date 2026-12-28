// Current teams, active and retired, Team + Era, Baseball-Reference links, and the newest season.
// The real players are copied from the full database. Their status is as of December 2026.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createCatalog, LEVELS, TEAM_ERAS } from '../core/catalog.js';
import { ask, brefUrl, checkSettings, giveUp, guess, newGame, publicView, randomGuess, resultOf } from '../core/engine.js';
import { interpret } from '../core/interpreter.js';
import { evaluate } from '../core/evaluator.js';
import { parseRetired, parseRosterPage } from '../scripts/fetch-status.mjs';
import { buildStatus, parseRosters } from '../scripts/update-status.mjs';
import { seasonTables, withSeasons } from '../scripts/build-season.mjs';

const json = (f) => JSON.parse(readFileSync(new URL(f, import.meta.url), 'utf8'));
const { moves, status, ...dataset } = json('./fixtures/real-history.json'); const teams = json('../data/teams.json');
const cat = createCatalog({ dataset: structuredClone(dataset), teams, difficulty: {}, moves, status });
const who = (n) => { const l = cat.players.filter((p) => p.name === n).sort((a, b) => cat.years(b).at(-1) - cat.years(a).at(-1)); assert.ok(l.length, n); return l[0]; }; // the most recent man of that name
const says = (q, name) => { const r = interpret(q, cat); assert.ok(r.ok, `${q}: ${r.message}`); return evaluate(r.query, who(name), cat); };
const ON_TEAM = ['Is he currently on a team?', 'Does he currently play for a team?', 'Is he on an MLB roster?', 'Does he have a team right now?', 'Is he on a team?', 'Is he on a major league team?', 'Is he signed to a team?', 'Is he under contract?', 'Is he on a 40-man roster?', 'Is he still in the majors?', 'Does he have a team?'];
const ACTIVE = ['Is he active?', 'Is he still active?', 'Is he still playing?', 'Is he an active player?', 'Active?']; const RETIRED = ['Is he retired?', 'Has he retired?', 'Is he inactive?', 'Is he no longer active?', 'Retired?', 'Is he a retired player?'];
const table = (names, active, team) => { for (const n of names) { for (const q of ACTIVE) assert.equal(says(q, n), active ? 'yes' : 'no', `${q} ${n}`); for (const q of RETIRED) assert.equal(says(q, n), active ? 'no' : 'yes', `${q} ${n}`); for (const q of ON_TEAM) assert.equal(says(q, n), team ? 'yes' : 'no', `${q} ${n}`); } };

test('signed players, free agents and retired players each get their own answers', () => {
  table(['Aaron Judge', 'Shohei Ohtani', 'Mike Trout', 'José Caballero', 'Kevin McGonigle'], true, true);
  table(['Andrew McCutchen', 'Max Scherzer'], true, false); // unsigned after playing in 2026
  table(['Hyun Jin Ryu'], true, false); // playing in Korea, not in the majors since 2023
  table(['Justin Verlander'], false, false); // played in 2026, then retired: the last season alone would get this wrong
  table(['Clayton Kershaw', 'Jesse Chavez', 'Derek Jeter', 'Babe Ruth', 'Jackie Robinson', 'Satchel Paige'], false, false);
  for (const n of ['Andrew McCutchen', 'Babe Ruth']) { assert.equal(says('Is he without a team?', n), 'yes'); assert.equal(says('Is he unsigned?', n), 'yes'); } assert.equal(says('Is he without a team?', 'Aaron Judge'), 'no');
});
test('the current club, not a recent one', () => {
  assert.equal(says('Does he currently play for the Mariners?', 'José Caballero'), 'yes'); assert.equal(says('Does he currently play for the Yankees?', 'José Caballero'), 'no'); assert.equal(says('Did he ever play for the Yankees?', 'José Caballero'), 'yes'); assert.equal(says('Did he ever play for the Mariners?', 'José Caballero'), 'yes');
  assert.equal(says('Does he currently play for the Rangers?', 'Andrew McCutchen'), 'no'); assert.equal(says('Did he ever play for the Rangers?', 'Andrew McCutchen'), 'yes'); assert.equal(says('Does he currently play in the AL?', 'Aaron Judge'), 'yes');
});
test('an unconfirmed status is never guessed, costs nothing and reads like a sentence', () => {
  const p = who('Aaron Judge'); const open = createCatalog({ dataset: structuredClone(dataset), teams, difficulty: {}, status: { ...status, players: { ...status.players, [p.id]: '?' } } });
  for (const q of ['Is he active?', 'Is he retired?', 'Is he currently on a team?', 'Does he currently play for the Yankees?']) { const g = { id: 'g', settings: { mode: 'classic', category: 'all', difficulty: 'easy', decade: null }, playerId: p.id, status: 'active', turns: 0, history: [], actions: {} }; const r = ask(g, q, open); assert.equal(r.accepted, false); assert.equal(g.turns, 0); assert.match(r.message, /hasn't been confirmed/); assert.doesNotMatch(r.message, /data|database|record|error/i); }
  assert.equal(says('Is he active?', 'Wander Franco'), 'yes'); assert.equal(says('Is he currently on a team?', 'Wander Franco'), 'unknown'); // restricted list
  // Someone newer than the status file isn't assumed retired.
  const none = createCatalog({ dataset: structuredClone(dataset), teams, difficulty: {}, status: { ...status, players: {} } }); const v = (n) => evaluate({ type: 'active', value: true }, none.players.find((x) => x.name === n), none); assert.equal(v('Aaron Judge'), 'unknown'); assert.equal(v('Babe Ruth'), 'no');
});
test('other questions keep their meaning', () => {
  const t = (q) => interpret(q, cat).query?.type; assert.equal(t('Did he retire in 2014?'), 'lastYear'); assert.equal(t('Was he active in the 1990s?'), 'played'); assert.equal(t('Did he sign with the Yankees?'), 'move'); assert.equal(t('Was he on the Yankees?'), 'team');
  for (const q of ['Is he a free agent?', 'Is he a free agent now?']) { const r = interpret(q, cat); assert.equal(r.code, 'ambiguous'); for (const s of r.suggestions) assert.ok(interpret(s, cat).ok, s); }
  assert.equal(t('Is he on a team that won the World Series?'), 'teamYear'); assert.equal(interpret('Was he on a team?', cat).ok, false);
});

test('evidence for active and retired, strongest first', () => {
  const P = (id, name, y, born = '1990-01-01', primary = 'LF') => ({ id, name, legalName: name, born, primary, batting: [{ y, t: 'mlb-147' }], pitching: [] });
  const players = [P('a', 'Al Signed', 2026), P('b', 'Bo Unsigned', 2026), P('c', 'Cy Quit', 2026), P('d', 'Di Overseas', 2019), P('e', 'Ed Oldtimer', 1955), P('f', 'Fy Open', 2025), P('g', 'Gus Hurt', 2024), P('h', 'Hal Dead', 2026), P('i', 'Ike Checked', 2025), P('j', 'Joe Twin', 2026, '1998-05-05', 'P'), P('k', 'Joe Twin', 2026, '1990-05-05', 'C'), P('l', 'Lou Moved', 2026)];
  const people = new Map(Object.entries({ a: 2026, b: 2026, c: 2026, d: 2026, e: 1957, f: 2025, g: 2024, h: 2026, i: 2025, j: 2026, k: 2026, l: 2026 }).map(([id, pro]) => [id, { pro, died: id === 'h' }]));
  const rosters = parseRosters('# note\n= mlb-147 | Yankees | 2026-12-01T00:00:00Z\nAl Signed; Gus Hurt; Joe Twin (born 1998); Lou Moved; Some Prospect\n= mlb-136 | Mariners | 2026-12-09T00:00:00Z\nLou Moved');
  const { status: s, review, minor } = buildStatus({ players, people, rosters, retired: ['Cy Quit | 2026-11'], articles: ['i | retired | Ike Checked'], season: 2026 });
  assert.deepEqual(Object.fromEntries(Object.entries(s).map(([k, v]) => [k, [v.s, v.team]])), { a: ['active', 'mlb-147'], b: ['active', null], c: ['retired', null], d: ['active', null], e: ['retired', null], f: ['unknown', null], g: ['active', 'mlb-147'], h: ['retired', null], i: ['retired', null], j: ['active', 'mlb-147'], k: ['active', null], l: ['active', 'mlb-136'] });
  assert.equal(minor.length, 1); assert.match(review.join(), /Lou Moved is listed by Yankees and Mariners/);
});

test('Team + Era: only his seasons with that club count', () => {
  const pool = (team, decade) => LEVELS.flatMap((difficulty) => cat.pool({ category: 'teamera', team, decade, difficulty })).map((p) => p.name); const [NYY, BOS, LAD, ATL, SEA, TEX, SFG] = [147, 111, 119, 144, 136, 140, 137].map((n) => `mlb-${n}`);
  const has = (l, yes, no) => { for (const n of yes) assert.ok(l.includes(n), `${n} missing`); for (const n of no) assert.ok(!l.includes(n), `${n} shouldn't be there`); };
  has(pool(NYY, 2020), ['Aaron Judge', 'José Caballero', 'Andrew McCutchen'].slice(0, 2), ['Derek Jeter', 'Andrew McCutchen']); // McCutchen was a Yankee in 2018 only
  has(pool(NYY, 2010), ['Andrew McCutchen', 'Derek Jeter', 'Aaron Judge', 'Ichiro Suzuki'], ['Rickey Henderson']); has(pool(NYY, 1980), ['Rickey Henderson', 'Don Mattingly', 'Dave Winfield'], ['Reggie Jackson'].slice(1));
  has(pool(BOS, 2000), ['Pedro Martinez', 'David Ortiz', 'Manny Ramirez'], ['Roger Clemens', 'Alex Rodriguez']); has(pool(BOS, 1990), ['Roger Clemens', 'Pedro Martinez'], ['David Ortiz']); has(pool(LAD, 2020), ['Shohei Ohtani', 'Clayton Kershaw', 'Mookie Betts'], []); has(pool(ATL, 1990), ['Chipper Jones'], ['Hank Aaron']); has(pool(ATL, 1960), ['Hank Aaron'], []);
  has(pool(SEA, 2000), ['Ichiro Suzuki', 'Alex Rodriguez'], []); has(pool(TEX, 2020), ['Andrew McCutchen', 'Corey Seager'], ['Alex Rodriguez']); has(pool(SFG, 1960), ['Willie Mays', 'Orlando Cepeda'], []);
  for (const f of cat.franchises.filter((x) => x.current)) for (const decade of TEAM_ERAS) for (const difficulty of LEVELS) {
    const s = checkSettings({ category: 'teamera', team: f.id, decade, difficulty }, cat).settings; assert.equal(s.decade, decade); const l = cat.pool(s); assert.equal(cat.open()[difficulty][`${f.id}|${decade}`] === true, l.length > 0);
    for (const p of l) { assert.ok([...p.batting, ...p.pitching].some((r) => r.t === f.id && r.y >= decade && r.y <= decade + 9), `${p.name} ${f.label} ${decade}`); assert.equal(cat.level(p, s), difficulty); }
    if (l.length) { const got = new Set(l.map((_, i) => newGame(s, cat, { id: 'x', random: () => (i + 0.5) / l.length }).game.playerId)); assert.equal(got.size, l.length); } else assert.equal(newGame(s, cat, { id: 'x' }).code, 'empty_pool');
  }
});
test('Team + Era games play, end and are saved like any other, and the old modes still work', () => {
  for (const bad of [{ team: NaN, decade: 1990 }, { team: 'mlb-147' }, { team: 'mlb-147', decade: 1950 }, { team: 'mlb-187', decade: 1960 }]) assert.ok(checkSettings({ category: 'teamera', difficulty: 'easy', ...bad }, cat).error);
  const { settings } = checkSettings({ category: 'teamera', team: 'mlb-147', decade: '2010', difficulty: 'easy' }, cat); assert.equal(settings.teamName, 'New York Yankees'); const { game } = newGame(settings, cat, { id: 'x', random: () => 0 });
  ask(game, 'Is he a pitcher?', cat); assert.equal(game.turns, 1); assert.ok(!JSON.stringify(publicView(game, cat)).includes(game.playerId)); randomGuess(game, cat, { random: () => 0.9 }); const r = resultOf(game, cat); assert.equal(r.category, 'teamera'); assert.equal(r.team, 'mlb-147'); assert.equal(r.decade, 2010);
  assert.ok(checkSettings({ category: 'team', team: 'mlb-187', difficulty: 'easy' }, cat).settings); assert.ok(checkSettings({ category: 'era', decade: 1910, difficulty: 'easy' }, cat).settings); assert.equal(checkSettings({ category: 'team', team: 'mlb-147', difficulty: 'easy' }, cat).settings.decade, null);
});

test('Baseball-Reference: his own page, only after the game, and never a guessed address', () => {
  const url = { 'Babe Ruth': 'r/ruthba01', 'Ken Griffey Jr.': 'g/griffke02', 'Ken Griffey': 'g/griffke01', 'Shohei Ohtani': 'o/ohtansh01', 'Kevin McGonigle': 'm/mcgonke01', 'Satchel Paige': 'p/paigesa01', 'Jackie Robinson': 'r/robinja02', 'Cal Ripken': 'r/ripkeca01' };
  for (const [n, u] of Object.entries(url)) assert.equal(brefUrl(who(n)), `https://www.baseball-reference.com/players/${u}.shtml`);
  for (const bbref of [undefined, null, '', 'x', 'javascript:alert(1)', '../evil01', 'ruthba01/../x']) assert.equal(brefUrl({ bbref }), null); assert.equal(new Set(cat.players.map(brefUrl)).size, cat.players.length);
  const start = () => ({ id: 'g', settings: { mode: 'classic', category: 'all', difficulty: 'easy', decade: null }, playerId: who('Babe Ruth').id, status: 'active', turns: 0, history: [], actions: {} });
  const g = start(); ask(g, 'Is he a pitcher?', cat); assert.doesNotMatch(JSON.stringify(publicView(g, cat)), /ruthba|baseball-reference/); assert.ok(guess(g, 'Babe Ruth', cat).correct); assert.deepEqual(publicView(g, cat).reveal, { name: 'Babe Ruth', photo: null, bref: 'https://www.baseball-reference.com/players/r/ruthba01.shtml' });
  const h = start(); giveUp(h); assert.match(publicView(h, cat).reveal.bref, /ruthba01/);
});

test('the 2026 season: who played, for whom, and what he did', () => {
  for (const n of ['Aaron Judge', 'Justin Verlander', 'Andrew McCutchen', 'Kevin McGonigle']) assert.equal(says('Did he play in 2026?', n), 'yes', n); for (const n of ['Clayton Kershaw', 'Derek Jeter', 'Hyun Jin Ryu']) assert.equal(says('Did he play in 2026?', n), 'no', n);
  assert.equal(says('Did he debut in 2026?', 'Kevin McGonigle'), 'yes'); assert.equal(says('Did he win Rookie of the Year?', 'Kevin McGonigle'), 'yes'); assert.equal(says('Did he win an MVP?', 'Kevin McGonigle'), 'no'); assert.equal(says('Was he an All-Star in 2026?', 'Justin Verlander'), 'yes'); assert.equal(says('Did he play for the Tigers?', 'Kevin McGonigle'), 'yes');
  const j = who('Aaron Judge').batting.find((r) => r.y === 2026); assert.equal(j.G, 66); assert.equal(j.HR, 18);
});
test('building a season from game records', () => {
  const row = (o) => ({ 'season.phase': 'R', 'appear.date': '2026-04-01', 'game.number': '0', B_G: '1', ...o }); const clubs = new Map([['NYA', { teamID: 'NYA', lgID: 'AL', divID: 'E', franchID: 'NYY', name: 'New York Yankees' }], ['BOS', { teamID: 'BOS', lgID: 'AL', divID: 'E', franchID: 'BOS', name: 'Boston Red Sox' }], ['LAN', { teamID: 'LAN', lgID: 'NL', divID: 'W', franchID: 'LAD', name: 'Los Angeles Dodgers' }]]);
  const playing = [row({ 'person.key': 'x1', 'game.key': 'g1', 'team.key': 'NYA', B_HR: '1' }), row({ 'person.key': 'x1', 'game.key': 'g1', 'team.key': 'NYA', P_G: '1', P_OUT: '18' }), row({ 'person.key': 'x1', 'game.key': 'g2', 'team.key': 'BOS', 'appear.date': '2026-07-01' }), row({ 'person.key': 'x1', 'game.key': 'a1', 'team.key': 'ALS', 'season.phase': 'A' }), row({ 'person.key': 'x1', 'game.key': 'w1', 'team.key': 'NYA', 'opponent.key': 'LAN', 'season.phase': 'W' })];
  const T = (t, o, p, w) => ({ 'team.key': t, 'opponent.key': o, 'season.phase': p, R_W: String(w) }); const teamGames = [T('NYA', 'BOS', 'R', 1), T('BOS', 'NYA', 'R', 0), T('LAN', 'NYA', 'R', 1), T('NYA', 'LAN', 'W', 1), T('LAN', 'NYA', 'W', 0)]; const args = { year: 2026, playing, teamGames, clubs, ids: new Map([['x1', 'manon01']]) };
  const { tables, last } = seasonTables(args); assert.deepEqual(tables.Batting.map((r) => [r.stint, r.teamID, r.G, r.HR]), [['1', 'NYA', '1', '1'], ['2', 'BOS', '1', '0']]); // two lines in one game are one game; the All-Star game isn't counted
  assert.equal(tables.Pitching.length, 1); assert.equal(tables.Pitching[0].IPouts, '18'); assert.equal(last.manon01, '2026-07-01'); assert.deepEqual(tables.SeriesPost.map((s) => [s.round, s.teamIDwinner, s.teamIDloser]), [['WS', 'NYA', 'LAN']]); assert.equal(tables.Teams.find((t) => t.teamID === 'NYA').WSWin, 'Y');
  assert.throws(() => seasonTables({ ...args, teamGames: [...teamGames, T('BOS', 'NYA', 'R', 1)] }), /ended in a tie/); assert.throws(() => seasonTables({ ...args, ids: new Map() }), /No player id/); assert.throws(() => seasonTables({ ...args, awards: { awards: { 'Most Valuable Player': { AL: ['No Body'] } }, allStars: {} } }), /0 players of that name/);
  // Lahman's own season wins as soon as it has one.
  const base = (y) => (n) => ({ Batting: [{ playerID: 'manon01', yearID: String(y) }], People: [{ playerID: 'manon01', finalGame: '2025-09-01' }] })[n] ?? null; const s = { year: 2026, tables, last };
  const w = withSeasons(base(2025), [s]); assert.equal(w.added.length, 1); assert.equal(w.table('Batting').length, 3); assert.equal(w.table('People')[0].finalGame, '2026-07-01'); assert.equal(withSeasons(base(2026), [s]).added.length, 0);
});

test('slips in the opening words and elsewhere are confirmed first', () => {
  const want = { 'Is he a pitcher?': ['I she a pitcher', 'i she a pitcher?', 'ishe a pitcher', 'si he a pitcher', 'is eh a pitcher', 'Is hea pitcher', 'is ge a pitcher', 'us he a pitcher', 'i s he a pitcher', 'is he a ptcher', 'is he a picther', 'I she a pticher'], 'Is he retired?': ['I she retired', 'is he retird', 'is he retried', 'ishe retired', 'id he retired', 'is he retire', 'did he retired'], 'Is he active?': ['I she active', 'is he actve', 'os he active', 'is he stil playing', 'is he stll active'], 'Is he inactive?': ['is he ina ctive', 'is he inactve', 'is he in active'],
    'Is he currently on a team?': ['I she currently on a team', 'dose he have a team', 'does he currantly play for a team', 'is he on a teem', 'is he on an mlb rostr'], 'Did he ever play for the Dodgers?': ['did he play for the dogers', 'di he play for the dodgers', 'did he paly for the dodgers', 'did hep lay for the dodgers', 'did he plaid for the dodgers', 'did he played for the dodgers'], 'Did he win a Cy Young?': ['did he win a sy young', 'did he win the cy yung'], 'Is he a second baseman?': ['is he a second basemen', 'is he a 2nd basman', 'is he a second baseball man'], 'Is he an outfielder?': ['is he a out fielder', 'is he an outfeilder'], 'Is he a catcher?': ['is he a cather', 'is he a chatcher'], 'Is he in the Hall of Fame?': ['is he in the hall of fme'], 'Was he drafted by the Yankees?': ['was he drafed by the yankees'], 'Was he born in Venezuela?': ['is he from venezeula'] };
  for (const [q, l] of Object.entries(want)) { const a = interpret(q.trim(), cat); assert.ok(a.ok, q); for (const t of l) { const r = interpret(t, cat); assert.equal(r.code, 'confirm', `${t}: ${r.message}`); assert.equal(r.suggestions.length, 1, t); assert.deepEqual(interpret(r.suggestions[0], cat).query, a.query, t); } }
});
test('a similar word is not enough', () => {
  for (const t of ['Was he a butter?', 'Did he play guitar?', 'Is he a doctor?', 'Is he on the bench?', 'Is he signed to Nike?', 'Did he win the lottery?', 'Is he an only child?', 'I like baseball', 'she sells pitchers', 'Did he play for the Lakers?', 'Did he play for the Pacers?', 'Was he born in Iran?']) assert.equal(interpret(t, cat).ok, false, t);
  // A surname on its own is a name, not a typo.
  const named = createCatalog({ dataset: { ...structuredClone(dataset), players: [...structuredClone(dataset.players).slice(0, 2), { ...structuredClone(dataset.players[0]), id: 'z', name: 'Ted Cather', legalName: 'Ted Cather' }] }, teams, difficulty: {} });
  assert.equal(interpret('Is he Cather?', named).ok, false); assert.equal(interpret('Is he a cather?', named).suggestions[0], 'Is he a catcher?');
  for (const t of ['Did he play for the rads?', 'Did he play for the mats?']) { const r = interpret(t, cat); assert.equal(r.code, 'confirm', t); assert.equal(r.suggestions.length, 2); }
});
test('reading roster and retirement pages', () => {
  const page = '{{MLB spring training roster\n|TeamName=X\n|Active=5<!-- note -->\n|Pitchers=\n{{MLBplayer|--|[[Al Ace]]}}\n{{MLBplayer|&nbsp;8|[[Bo Bat (baseball)|Bo Bat]]}}\n{{MLBplayer|45|[[Luis Ortiz (pitcher, born 1999)|Luis Ortiz]]}}\n\n|Two-way=\n{{MLBplayer|17|[[Cy Two]]}}\n|DH=\n{{MLBplayer|3|[[Will Smith (catcher)|Will Smith]]}}\n|InactivePitchers=\n*{{MLBplayer|--|[[Not Yet]]}}\n|Manager=\n{{MLBplayer|1|[[The Boss]]}}\n|Coaches=\n{{MLBplayer|2|Some Coach}} {{small|(hitting)}}\n|Restricted=\n{{MLBplayer|5|[[Ed Out]]}}\n}}<noinclude>{{doc}}</noinclude>';
  assert.deepEqual(parseRosterPage(page), { players: ['Al Ace', 'Bo Bat', 'Luis Ortiz (born 1999)', 'Cy Two', 'Will Smith (catcher)'], restricted: ['Ed Out'] });
  assert.deepEqual(parseRetired('==Retirements==\nText\n\n*[[Chris Taylor (baseball)|Chris Taylor]] &ndash; May 24<ref>{{cite web |title=x}}</ref>\n*[[Gio Urshela]] &ndash; May 18<ref name="a"/>'), ['Chris Taylor | May 24', 'Gio Urshela | May 18']);
});
