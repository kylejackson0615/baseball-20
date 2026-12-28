// Position groups, several teams, October by club, seasons by club, moves and the By Team category. The players and their records are
// real, copied from the Lahman and Retrosheet imports. The expected answers are from baseball history, not from the engine.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createCatalog, LEVELS } from '../core/catalog.js';
import { interpret } from '../core/interpreter.js';
import { evaluate } from '../core/evaluator.js';
import { describe } from '../core/describe.js';
import { ask, checkSettings, giveUp, newGame, publicView, randomGuess } from '../core/engine.js';
import { packMoves, unpackMoves } from '../core/pack.js';
import { buildMoves, readTransactions } from '../scripts/import-transactions.mjs';
import { matchIds } from '../scripts/match-mlb-ids.mjs';
import { createApp } from '../server/app.js';
import { sqliteStore } from '../server/store-sqlite.js';
import { cat as sampleCat } from './helpers.js';

const json = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url)));
const { moves, status: _status, ...dataset } = json('./fixtures/real-history.json'); const teams = json('../data/teams.json'); const difficulty = json('../data/difficulty.json');
const cat = createCatalog({ dataset, teams, difficulty, moves });
// Where two men share a name, the one who came up first is meant: Pedro Martinez of 1992, Vladimir Guerrero of 1996.
const who = (n) => { const p = cat.players.filter((x) => x.name === n).sort((a, b) => cat.years(a)[0] - cat.years(b)[0]); assert.ok(p.length, n); return p[0]; };
const read = (q) => { const r = interpret(q, cat); assert.ok(r.ok, `${q}: ${r.message}`); return r; };
// check('question', 'yes players', 'no players', 'declined players')
const check = (q, y = '', n = '', u = '') => { const { query } = read(q); for (const [want, l] of [['yes', y], ['no', n], ['unknown', u]]) for (const name of l.split(', ').filter(Boolean)) assert.equal(evaluate(query, who(name), cat), want, `${q} ${name}`); };
const refuse = (q, code) => { const r = interpret(q, cat); assert.equal(r.ok, false, `${q} was read as ${JSON.stringify(r.query)}`); if (code) assert.equal(r.code, code, q); return r; };

test('left side of the infield: third base or shortstop, either one', () => {
  for (const q of ['Did he play on the left side of the infield?', 'Was he a left-side infielder?', 'Did he play left infield?']) check(q, 'Alex Rodriguez, Derek Jeter, Brooks Robinson, Ozzie Smith, Ernie Banks', 'Ted Williams, Sandy Koufax, David Ortiz');
  check('Was he primarily a left-side infielder?', 'Alex Rodriguez, Chipper Jones', 'Ernie Banks'); // Banks played more games at first base
});
test('right side of the infield: first or second base', () => {
  for (const q of ['Did he play on the right side of the infield?', 'Was he a right-side infielder?', 'Did he play right infield?']) check(q, 'Lou Gehrig, Don Mattingly, Roberto Alomar, Ernie Banks', 'Derek Jeter, Ozzie Smith, Sandy Koufax');
});
test('up the middle: catcher, second base, shortstop or center field, never first or third', () => {
  for (const q of ['Did he play up the middle?', 'Was he a middle-of-the-field player?', 'Did he play a premium up-the-middle position?']) check(q, 'Yogi Berra, Willie Mays, Derek Jeter, Roberto Alomar', 'Lou Gehrig, Ted Williams, David Ortiz');
  assert.ok(!who('Chipper Jones').positions.C); check('Was he primarily an up-the-middle player?', 'Willie Mays, Alex Rodriguez', 'Brooks Robinson, Chipper Jones');
});
test('several qualifying positions, one qualifying position, and batting side', () => {
  const at = (n) => Object.keys(who(n).positions); assert.ok(at('Alex Rodriguez').includes('3B') && at('Alex Rodriguez').includes('SS')); assert.ok(!at('Ozzie Smith').includes('3B')); // two ways in, and one
  check('Did he bat from the left side?', 'Babe Ruth, Ted Williams', 'Derek Jeter'); check('Is he a left-handed hitter?', 'Lou Gehrig', 'Alex Rodriguez');
});
test('positions by season and by club', () => {
  check('Did he play shortstop for the Yankees?', 'Derek Jeter', 'Babe Ruth, Don Mattingly'); check('Did he play on the left side of the infield in 2003?', 'Alex Rodriguez, Derek Jeter', 'Ken Griffey Jr.');
  check('Was he primarily a shortstop for the Rangers?', 'Alex Rodriguez'); check('Was he primarily a third baseman for the Yankees?', 'Alex Rodriguez', 'Derek Jeter'); check('Did he play center field for the Reds?', 'Ken Griffey Jr.');
});

test('several teams: any of them', () => {
  check('Did he play for the Angels, Rangers, or Athletics?', 'Reggie Jackson, Nolan Ryan, Rickey Henderson, Alex Rodriguez', 'Derek Jeter, Babe Ruth'); check('Did he ever play for the Yankees, Red Sox, or Blue Jays?', 'Roger Clemens, Dave Winfield, Ted Williams', 'Hank Aaron');
  check('Did he play for either the Dodgers or Giants?', 'Willie Mays, Sandy Koufax', 'Ernie Banks'); check('Did he play for the Yankees or Red Sox in the 1980s?', 'Roger Clemens, Dave Winfield', 'Derek Jeter');
});
test('several teams: all of them, exactly one, and unclear lists', () => {
  check('Did he play for both the Yankees and Red Sox?', 'Babe Ruth, Rickey Henderson, Roger Clemens', 'Derek Jeter, Ted Williams'); check('Did he play for the Red Sox, Dodgers and Mets?', 'Pedro Martinez, Rickey Henderson', 'Mike Piazza'); check('Did he play for all of the Angels, Rangers and Astros?', 'Nolan Ryan', 'Reggie Jackson');
  check('Did he play for either the Yankees or the Red Sox but not both?', 'Derek Jeter, Ted Williams', 'Babe Ruth, Hank Aaron'); refuse('Did he play for all three of these teams?', 'ambiguous'); refuse('Did he play for the Yankees and Mets or Cubs?', 'ambiguous');
  const two = refuse('Did he play for the Yankees Mets Cubs?', 'ambiguous'); assert.equal(two.suggestions.length, 2); two.suggestions.forEach(read);
});
test('historical names and moves keep franchises apart', () => {
  check('Did he play for the Brooklyn Dodgers or the New York Giants?', 'Willie Mays, Sandy Koufax', 'Mike Piazza'); check('Did he play for the Montreal Expos or the Washington Nationals?', 'Pedro Martinez, Vladimir Guerrero');
  check('Did he play for the Senators or the Browns?', 'Satchel Paige', 'Alex Rodriguez'); // St. Louis Browns; the Senators became the Rangers and the Twins
});

test('an October appearance for a club is not the same as being on the club that year', () => {
  check('Did he appear in the postseason with the Dodgers?', 'Mike Piazza, Manny Ramirez, Mookie Betts', 'Pedro Martinez, Derek Jeter'); check('Did he play in the playoffs with the Red Sox?', 'Ted Williams, Dennis Eckersley, Pedro Martinez', 'Lou Brock');
  check('Did he play in the postseason with both the Indians and the Red Sox?', 'Manny Ramirez', 'David Ortiz'); check('Did he play in the postseason with the Athletics or Yankees?', 'Reggie Jackson, Dennis Eckersley, Derek Jeter', 'Ernie Banks');
  // Ruth's 1916 season with Boston, and Aaron Judge's Yankees. Banks never got there. Seaver was on the 1986 Red Sox, who won the pennant, but was hurt and never pitched that October.
  check('Did he play for the Red Sox in a season they made the playoffs?', 'Tom Seaver'); check('Did he play in the playoffs with the Red Sox?', '', 'Tom Seaver'); check('Was he on a playoff team?', 'Aaron Judge', 'Ernie Banks');
  const r = refuse('Did he make the playoffs with the Yankees?', 'ambiguous'); r.suggestions.forEach(read);
});
test('division, pennant and World Series seasons', () => {
  check('Did he play for a team that won its division?', 'Mike Trout, Ken Griffey Jr.', 'Ernie Banks, Ted Williams'); check('Did he play for the Rangers when they won the World Series?', 'Corey Seager', 'Nolan Ryan, Alex Rodriguez');
  check('Did he play for a team that won the pennant?', 'Ted Williams, Tom Seaver', 'Ernie Banks, Mike Trout'); check('Did he play for the Yankees in a season they reached the World Series?', 'Dave Winfield', 'Don Mattingly'); // 1981; Mattingly came up in 1982
});
test('periods: last five years, since, between, before, and decades', () => {
  const r = read('Did he play in the playoffs with the Angels in the last five years?'); assert.deepEqual(r.query.when, { from: 2022, to: 2026 }); assert.match(r.read, /from 2022 to 2026/); assert.equal(evaluate(r.query, who('Mike Trout'), cat), 'no'); // his only October was 2014
  check('Did he play in the playoffs with the Angels in the last fifteen years?', 'Mike Trout'); check('Did he win a World Series in the last ten years?', 'Mookie Betts, Corey Seager', 'Derek Jeter, David Ortiz');
  check('Did he appear in the postseason since 2015?', 'Aaron Judge', 'Mike Trout, Derek Jeter'); check('Did he appear in the postseason between 2010 and 2020?', 'Derek Jeter, Mike Trout', 'Ken Griffey Jr.'); check('Did he win a World Series before 2000?', 'Derek Jeter, Babe Ruth', 'David Ortiz'); check('Did he win a World Series during the 2020s?', 'Mookie Betts', 'David Ortiz');
  refuse('Did he play in the playoffs this season?', 'no_data');
});
test('titles and awards belong to the club of that season', () => {
  check('Did he win a World Series with the Yankees?', 'Babe Ruth, Derek Jeter, Reggie Jackson, Alex Rodriguez, Roger Clemens', 'Don Mattingly, Dave Winfield, Rickey Henderson'); check('Did he win a World Series with the Cardinals?', 'Albert Pujols, Lou Brock, Ozzie Smith');
  check('Did he win an MVP with the Angels?', 'Mike Trout, Vladimir Guerrero, Shohei Ohtani', 'Reggie Jackson, Albert Pujols'); check('Did he win a Cy Young Award with the Mets?', 'Tom Seaver', 'Pedro Martinez'); check('Did he win a Gold Glove while playing for the Orioles?', 'Brooks Robinson, Roberto Alomar, Cal Ripken');
  check('Did he win an award with more than one franchise?', 'Alex Rodriguez, Frank Robinson', 'Derek Jeter'); check('Did he win a World Series with a team other than the one he debuted with?', 'Babe Ruth, David Ortiz', 'Derek Jeter'); check('Did he win a World Series with a team other than the one he debuted with?', 'Carlos Beltran');
});

test('seasons with a club count once each, by games played', () => {
  check('Did he play exactly 20 seasons for the Yankees?', 'Derek Jeter'); check('Did he play exactly 19 seasons for the Red Sox?', 'Ted Williams'); check('Did he play for the Dodgers for at least five seasons?', 'Sandy Koufax, Mike Piazza', 'Manny Ramirez, Pedro Martinez');
  check('Did he spend ten seasons with the Red Sox?', 'Ted Williams, David Ortiz, Roger Clemens', 'Pedro Martinez, Babe Ruth'); check('Did he play for the Mets for more than three years?', 'Mike Piazza, Pedro Martinez', 'Rickey Henderson, Willie Mays'); check('Did he play fewer than 3 seasons with the Mets?', 'Willie Mays, Rickey Henderson', 'Tom Seaver');
  check('Did he play for the same team for his entire career?', 'Derek Jeter, Ted Williams, Ernie Banks', 'Babe Ruth'); check('Did he play at least 20 seasons for one team?', 'Derek Jeter, Cal Ripken, Brooks Robinson', 'Rickey Henderson'); check('Did he play more seasons for the Angels than any other team?', 'Mike Trout', 'Reggie Jackson');
  // Henderson played for two clubs in 1989, 1993, 1997 and 2000, and for Oakland in 14 different seasons across four stays.
  const h = who('Rickey Henderson'); assert.equal(cat.stints(h).filter((s) => s.y === 1989).length, 2); check('Did he play exactly 14 seasons for the Athletics?', 'Rickey Henderson');
  for (const q of ['How many years did he play for the Yankees?', 'Which team did he play for the most seasons?']) refuse(q, 'not_yes_no'); refuse('How many years did he play for the Yankees?').suggestions.forEach(read);
});

test('trades to and from teams are only recorded trades', () => {
  check('Was he traded to the Yankees?', 'Alex Rodriguez, Roger Clemens, Rickey Henderson', 'Babe Ruth, Reggie Jackson, Dave Winfield, Derek Jeter'); check('Was he sold to the Yankees?', 'Babe Ruth', 'Reggie Jackson'); check('Was he traded away from the Red Sox?', 'Manny Ramirez', 'Babe Ruth, Ted Williams');
  check('Did the Dodgers trade for him?', 'Manny Ramirez, Frank Robinson', 'Mike Piazza'); check('Was he traded from the Reds to the Orioles?', 'Frank Robinson', 'Ken Griffey Jr.'); check('Was he traded in 1964?', 'Lou Brock', 'Hank Aaron'); check('Was he ever traded?', 'Steve Carlton, Tom Seaver, Hank Aaron, Willie Mays', 'Derek Jeter, Cal Ripken, Chipper Jones');
  check('Was he traded more than once?', 'Ken Griffey Jr., Tom Seaver', 'Derek Jeter, Alex Rodriguez');
});
test('free agency, the draft, waivers and releases', () => {
  check('Did he sign with the Yankees as a free agent?', 'Reggie Jackson, Dave Winfield, Carlos Beltran', 'Babe Ruth, Don Mattingly'); check('Did he sign with the Angels as a free agent?', 'Albert Pujols, Reggie Jackson, Vladimir Guerrero', 'Nolan Ryan'); check('Was he signed by the Mets?', 'Pedro Martinez, Tom Seaver');
  check('Did he leave the Mariners in free agency?', 'Alex Rodriguez', 'Ken Griffey Jr.'); check('Was he drafted by the Yankees?', 'Derek Jeter, Don Mattingly', 'Reggie Jackson, Babe Ruth'); check('Was he drafted?', 'Mike Piazza, Reggie Jackson', 'Willie Mays, Lou Gehrig');
  check('Was he drafted in the first round?', 'Derek Jeter, Ken Griffey Jr., Manny Ramirez', 'Mike Piazza, Albert Pujols, Don Mattingly'); check('Was he the first overall pick?', 'Ken Griffey Jr., Alex Rodriguez, Chipper Jones', 'Derek Jeter, Reggie Jackson'); check('Was he claimed off waivers?', 'Manny Ramirez', 'Derek Jeter'); check('Was he released by the Twins?', 'David Ortiz');
});
test('coming back to a former club', () => {
  check('Did he return to a team after being traded away?', 'Ken Griffey Jr., Reggie Jackson, Rocky Colavito, Tom Seaver', 'Derek Jeter, Alex Rodriguez'); check('Did he return to the Mariners after being traded away?', 'Ken Griffey Jr.', 'Alex Rodriguez'); check('Did he return to a former team?', 'Rickey Henderson', 'Derek Jeter, Babe Ruth');
});
test('a missing or incomplete history is declined, never answered No', () => {
  const later = who('Aaron Judge'); assert.equal(evaluate(read('Was he traded?').query, later, cat), 'unknown'); // the records end in 2021 and he was still playing
  assert.equal(evaluate(read('Was he traded before 2020?').query, later, cat), 'no'); assert.equal(evaluate(read('Was he drafted by the Yankees?').query, later, cat), 'yes');
  assert.equal(evaluate(read('Was he traded?').query, who('Satchel Paige'), cat), 'unknown'); // Negro Leagues moves are not recorded
  const none = createCatalog({ dataset, teams, difficulty }); for (const q of ['Was he traded?', 'Was he drafted by the Yankees?', 'Was he claimed off waivers?']) assert.equal(interpret(q, none).code, 'no_field', q); // no file: refused before any player is looked at
  for (const q of ['Did he sign an extension with the Yankees?', 'Was he an international signing?', 'Did he sign a minor league contract?']) refuse(q, 'no_field');
});
test('Retrosheet rows: layout checks, id matching, undone trades and gaps', () => {
  const head = 'primary_date,time,approximate_indicator,secondary_date,approximate_indicator_secondary,transaction_ID,player,type,from_team,from_league,to_team,to_league,draft_type,draft_round,pick_number,info\n';
  const line = (d, id, type, f = '', t = '') => `"${d}",,,,,${id},"grifk002","${type}","${f}","","${t}","",,,,\n`; assert.throws(() => readTransactions('a,b\n1,2\n'), /columns/); assert.throws(() => readTransactions(`${head}bad,row\n`), /row 1/);
  const p = who('Ken Griffey Jr.'); const ids = { 'SEA': 'mlb-136', CIN: 'mlb-113', CHA: 'mlb-145' }; const seasons = [];
  for (let y = 1987; y <= 2010; y++) for (const c of Object.keys(ids)) seasons.push({ yearID: String(y), teamID: c, teamIDretro: c }); const people = [{ playerID: 'griffke02', retroID: 'grifk002' }, { playerID: 'griffke01', retroID: 'grifk001' }];
  const go = (text) => buildMoves({ rows: readTransactions(head + text), people, seasons, teamId: (y, t) => ids[t], players: [p, who('Ken Griffey')] }).moves[p.id];
  const ok = line('19870602', 1, 'Da', '', 'SEA') + line('20000210', 2, 'T', 'SEA', 'CIN') + line('20080731', 3, 'T', 'CIN', 'CHA') + line('20090218', 4, 'F ', '', 'SEA');
  assert.equal(go(ok).full, true); assert.equal(go(ok).moves.length, 4); assert.equal(go(ok.replace(/.*,2,.*\n/, '')).full, false); // how he reached Cincinnati is missing
  const undone = go(line('19870602', 1, 'Da', '', 'SEA') + line('19950601', 2, 'T', 'SEA', 'CHA') + line('19950603', 3, 'Tv', 'CHA', 'SEA')).moves; assert.ok(undone.filter((m) => m.k === 'trade').every((m) => m.open));
  assert.deepEqual(unpackMoves(JSON.parse(JSON.stringify(packMoves(moves)))), moves);
});

test('every new question reads back as the same question', () => {
  const T = ['yankees', 'red sox']; const list = [{ type: 'teams', teams: ['angels', 'athletics', 'rangers'], mode: 'any' }, { type: 'teams', teams: T, mode: 'one' }, { type: 'teams', teams: ['cubs', 'mets', 'yankees'], when: { from: 2010, to: 2019 } }, { type: 'postseason', series: 'any', team: 'angels', when: { from: 2021, to: 2025 } }, { type: 'postseason', series: 'WS', team: 'mets' }, { type: 'postseasonTeams', series: 'any', teams: ['cardinals', 'red sox'] }, { type: 'postseasonTeams', series: 'WS', teams: ['cardinals', 'red sox'], mode: 'any' },
    ...['post', 'div', 'pennant', 'wsp', 'ws'].flatMap((did) => [{ type: 'teamYear', did }, { type: 'teamYear', did, team: 'rangers', when: { from: 1990, to: 1999 } }]), ...['gte', 'gt', 'lte', 'lt', 'eq'].map((op) => ({ type: 'teamSeasons', team: 'dodgers', op, n: 5 })), { type: 'teamSeasons', op: 'gte', n: 10 }, { type: 'returned' }, { type: 'returned', team: 'mariners', traded: true }, { type: 'returned', traded: true },
    ...['LSI', 'RSI', 'UTM'].flatMap((pos) => [{ type: 'position', pos, mode: 'ever' }, { type: 'position', pos, mode: 'primary' }, { type: 'position', pos, mode: 'ever', team: 'mets', when: { from: 2004, to: 2004 } }]), { type: 'position', pos: 'SS', mode: 'is', team: 'yankees' }, { type: 'position', pos: 'CF', mode: 'primary', team: 'reds' },
    ...['trade', 'purchase'].flatMap((kind) => [{ type: 'move', kind, op: 'gte', n: 1 }, { type: 'move', kind, dir: 'to', team: 'yankees', op: 'gte', n: 1 }, { type: 'move', kind, dir: 'from', team: 'yankees', op: 'gte', n: 1 }]), { type: 'move', kind: 'trade', op: 'gte', n: 2 }, { type: 'move', kind: 'trade', dir: 'to', team: 'orioles', from: 'reds', op: 'gte', n: 1 },
    ...['sign', 'amateur', 'draft', 'rule5', 'waiver', 'expansion'].flatMap((kind) => [{ type: 'move', kind, op: 'gte', n: 1 }, { type: 'move', kind, dir: 'to', team: 'mets', op: 'gte', n: 1, when: { from: 1990, to: 1999 } }]), { type: 'move', kind: 'signAny', dir: 'to', team: 'mets', op: 'gte', n: 1 }, { type: 'move', kind: 'granted', op: 'gte', n: 1 }, { type: 'move', kind: 'leftFA', op: 'gte', n: 1 }, { type: 'move', kind: 'leftFA', dir: 'from', team: 'mets', op: 'gte', n: 1 }, { type: 'move', kind: 'release', dir: 'from', team: 'mets', op: 'gte', n: 1 }, { type: 'move', kind: 'draft', round: 1, op: 'gte', n: 1 }, { type: 'move', kind: 'draft', round: 13, dir: 'to', team: 'cardinals', op: 'gte', n: 1 }, { type: 'move', kind: 'draft', pick: 1, op: 'gte', n: 1 }];
  const sort = (q) => JSON.stringify(q, Object.keys(q).concat('from', 'to').sort());
  for (const q of list) { const s = describe(q, cat); const r = interpret(s, cat); assert.ok(r.ok, `${s}: ${r.message}`); assert.equal(sort(r.query), sort({ ...q, ...(q.teams ? { teams: [...q.teams].sort() } : {}) }), s); }
});
test('typos in the new questions are fixed or confirmed', () => { for (const q of ['Was he tradd to the Yankees?', 'Did he play on the lft side of the infield?', 'Was he claimed off waviers?', 'Did he play for the Yankes, Mets or Cubs?']) { const r = interpret(q, cat); assert.ok(r.ok || r.code === 'confirm', `${q}: ${r.message}`); } });

test('By Team: real appearances for the franchise, in every era and under every name', () => {
  const pool = (label, d) => { const t = cat.franchises.find((f) => f.label.startsWith(label)); assert.ok(t, label); return cat.pool({ category: 'team', team: t.id, difficulty: d }).map((p) => p.name); };
  const yanks = pool('New York Yankees'); for (const n of ['Babe Ruth', 'Lou Gehrig', 'Derek Jeter', 'Aaron Judge', 'Rickey Henderson', 'Ken Griffey']) assert.ok(yanks.includes(n), n); assert.ok(!yanks.includes('Ted Williams')); assert.ok(!yanks.includes('Ken Griffey Jr.'));
  const giants = pool('San Francisco Giants'); assert.ok(giants.includes('Willie Mays') && giants.includes('Carlos Beltran')); assert.ok(pool('Los Angeles Dodgers').includes('Sandy Koufax')); assert.ok(pool('Baltimore Orioles').includes('Satchel Paige')); assert.ok(pool('Washington Nationals').includes('Vladimir Guerrero')); // New York, Brooklyn, the St. Louis Browns, Montreal
  assert.ok(!pool('Boston Red Sox').includes('Lou Brock'));
  assert.equal(cat.franchises.filter((f) => f.current).length, 30); assert.equal(new Set(cat.franchises.map((f) => f.id)).size, teams.length);
  for (const d of LEVELS) for (const f of cat.franchises) assert.equal(cat.open()[d][f.id] === true, cat.pool({ category: 'team', team: f.id, difficulty: d }).length > 0); assert.ok(pool('New York Yankees', 'easy').every((n) => cat.level(who(n), { category: 'team', team: 'mlb-147' }) === 'easy'));
});
test('By Team games are dealt, saved and finished like any other', () => {
  const bad = checkSettings({ category: 'team', difficulty: 'easy', team: 'nope' }, cat); assert.equal(bad.error, 'Pick a team.'); const s = checkSettings({ category: 'team', difficulty: 'easy', team: 'mlb-147' }, cat).settings; assert.equal(s.teamName, 'New York Yankees');
  for (let i = 0; i < 40; i++) { const { game } = newGame(s, cat, { id: 'x', random: () => i / 40 }); assert.ok(cat.stints(cat.byId.get(game.playerId)).some((t) => t.t === 'mlb-147')); const v = JSON.stringify(publicView(game, cat)); assert.ok(!v.includes(game.playerId) && !v.includes(cat.byId.get(game.playerId).name)); }
  const { game } = newGame(s, cat, { id: 'x', random: () => 0 }); ask(game, 'Was he traded?', cat); randomGuess(game, cat, { random: () => 0.5 }); assert.ok(['won', 'lost'].includes(game.status)); const g2 = newGame(s, cat, { id: 'y' }).game; giveUp(g2); assert.equal(g2.status, 'lost');
});
test('no screen or response shows how many players a choice has', async () => {
  const app = createApp({ catalog: cat, store: sqliteStore(':memory:') }); await new Promise((r) => app.listen(0, r)); const url = `http://localhost:${app.address().port}`;
  try {
    const cfg = await (await fetch(`${url}/api/config`)).json(); assert.equal(cfg.pools, undefined); assert.equal(cfg.meta.players, undefined); for (const o of Object.values(cfg.open)) for (const v of Object.values(o)) assert.equal(v, true); assert.ok(!JSON.stringify(cfg).includes(`:${cat.players.length},`)); assert.equal(cfg.franchises.length, teams.length);
    const g = await (await fetch(`${url}/api/games`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ category: 'team', team: 'mlb-111', difficulty: 'easy' }) })).json(); assert.equal(g.game.settings.team, 'mlb-111'); assert.equal(g.game.reveal, null);
  } finally { app.close(); }
  for (const f of ['../web/app.js', '../web/index.html', '../preview/api-client.js']) assert.ok(!/in this pool|\$\{m\.players\}|pool\([^)]*\)\.length/.test(readFileSync(new URL(f, import.meta.url), 'utf8')), f);
});

test('headshots: the right man by permanent id, and none at all when unsure', async () => {
  const P = (playerID, nameLast, birthYear, bbrefID, retroID = '') => ({ playerID, nameLast, birthYear, bbrefID, retroID }); const R = (key_bbref, key_mlbam, name_last, birth_year, key_retro = '') => ({ key_bbref, key_mlbam, name_last, birth_year, key_retro });
  // Father and son; and the case found in the real files, where a blank id was next to a namesake's.
  const { ids } = matchIds([P('griffke01', 'Griffey', '1950', 'griffke01', 'grifk001'), P('griffke02', 'Griffey', '1969', 'griffke02', 'grifk002'), P('anderbi02', 'Anderson', '1913', 'anderbi03'), P('anderbi03', 'Anderson', '1907', ''), P('a', 'Brown', '1907', 'brownba02', 'browb107'), P('b', 'Brown', '1907', 'brownba02', 'browb107')], [R('griffke01', '115136', 'Griffey', '1950', 'grifk001'), R('griffke02', '115135', 'Griffey', '1969', 'grifk002'), R('anderbi03', '820716', 'Anderson', '1913'), R('brownba02', '820349', 'Brown', '1907', 'browb107')]);
  assert.deepEqual([...ids], [['griffke01', 115136], ['griffke02', 115135], ['anderbi02', 820716]]); // the two Browns share one id, so neither gets it
  assert.equal(who('Ken Griffey Jr.').mlbId, 115135); assert.equal(who('Ken Griffey').mlbId, 115136); const seen = cat.players.map((p) => p.mlbId).filter(Boolean); assert.equal(new Set(seen).size, seen.length);
  // The server gives a photo address only for a known id, and only after the game ends.
  const bare = { ...dataset, players: dataset.players.filter((p) => p.name === 'Babe Ruth').map((p) => ({ ...p, mlbId: null })) };
  for (const [d, want] of [[{ ...dataset, players: dataset.players.filter((p) => p.name === 'Babe Ruth') }, /people\/121578\/headshot/], [bare, null]]) {
    const app = createApp({ catalog: createCatalog({ dataset: d, teams, difficulty, moves }), store: sqliteStore(':memory:') }); await new Promise((r) => app.listen(0, r)); const url = `http://localhost:${app.address().port}`; const post = (p, b, c) => fetch(url + p, { method: 'POST', headers: { 'content-type': 'application/json', ...(c ? { cookie: c } : {}) }, body: JSON.stringify(b) });
    try { const r = await post('/api/games', { category: 'all', difficulty: 'easy' }); const c = r.headers.get('set-cookie').split(';')[0]; const { game } = await r.json(); assert.equal(game.reveal, null); const end = await (await post(`/api/games/${game.id}/giveup`, {}, c)).json(); assert.equal(end.game.reveal.name, 'Babe Ruth'); assert.deepEqual(Object.keys(end.game.reveal), ['name', 'photo', 'bref']); if (want) assert.match(end.game.reveal.photo.url, want); else assert.equal(end.game.reveal.photo, null); } finally { app.close(); }
  }
});
test('the small sample still plays, and declines what it has no data for', () => { assert.equal(interpret('Did he play shortstop in 1999?', sampleCat).code, 'no_field'); assert.equal(interpret('Was he traded?', sampleCat).code, 'no_field'); assert.ok(interpret('Did he play up the middle?', sampleCat).ok); });

test('traded to a team: only a recorded trade that sent him there', () => {
  // Kent came from Cleveland in November 1996. Bonds signed as a free agent. Cepeda and Perry came up with the Giants and were traded away.
  for (const q of ['Was he traded to the Giants?', 'Was he ever traded to the Giants?', 'Did he get traded to the Giants?', 'Was he traded to San Francisco?', 'Did the Giants trade for him?', 'Did he arrive in San Francisco through a trade?', 'Was he dealt to the Giants?', 'Did the Giants acquire him in a trade?', 'Did he join the Giants via trade?', 'Was he sent to the Giants in a trade?', 'Did he land in San Francisco through a trade?', 'Traded to the Giants?']) check(q, 'Jeff Kent', 'Barry Bonds, Orlando Cepeda, Gaylord Perry');
  check('Did he play for the Giants?', 'Jeff Kent, Barry Bonds, Orlando Cepeda, Gaylord Perry'); check('Did he sign with the Giants as a free agent?', 'Barry Bonds', 'Jeff Kent, Orlando Cepeda'); check('Was he traded from the Giants?', 'Orlando Cepeda, Gaylord Perry', 'Barry Bonds');
  check('Did the Red Sox trade for him?', 'Pedro Martinez', 'David Ortiz, Manny Ramirez'); check('Did he arrive in Boston through a trade?', 'Pedro Martinez', 'David Ortiz'); check('Was he ever traded to the Yankees?', 'Alex Rodriguez, Roger Clemens', 'Babe Ruth, Reggie Jackson');
});
test('traded to a team from another, more than once, and in a year', () => {
  for (const q of ['Was he traded to the Giants from the Indians?', 'Was he traded from the Indians to the Giants?', 'Was he traded by the Indians to the Giants?', 'Was he acquired by the Giants from the Indians in a trade?', 'Did the Giants acquire him in a trade from the Indians?', 'Did he go from the Indians to the Giants in a trade?', 'Did the Indians trade him to the Giants?']) check(q, 'Jeff Kent', 'Barry Bonds');
  check('Was he traded to the Giants from the Pirates?', '', 'Barry Bonds, Jeff Kent'); // Bonds left Pittsburgh as a free agent; Kent came from Cleveland
  check('Was he traded to the Giants more than once?', '', 'Jeff Kent, Barry Bonds'); check('Was he traded to the Mets more than once?', '', 'Jeff Kent, Mike Piazza'); check('Was he traded to the Giants in 1996?', 'Jeff Kent'); check('Was he traded to the Giants in 2002?', '', 'Jeff Kent');
});
test('a trade counts even if he never appeared for the new club', () => {
  check('Was he traded to the Giants?', 'Jackie Robinson'); check('Did he play for the Giants?', '', 'Jackie Robinson'); check('Was he traded to the Phillies?', 'Curt Flood'); check('Did he play for the Phillies?', '', 'Curt Flood'); check('Did the Cardinals trade him to the Phillies?', 'Curt Flood');
  assert.notEqual(evaluate(read('Did he return to a team after being traded away?').query, who('Jackie Robinson'), cat), 'yes'); // he retired
  // The date, kind and both clubs are kept.
  assert.deepEqual(cat.movesOf(who('Jackie Robinson')).moves.find((m) => m.k === 'trade'), { d: '19561213', k: 'trade', f: 'mlb-119', t: 'mlb-137' });
});
test('trades under historical names', () => { check('Was he traded to the New York Giants?', 'Jackie Robinson, Rogers Hornsby', 'Jeff Kent, Barry Bonds'); check('Was he traded to the San Francisco Giants?', 'Jeff Kent', 'Rogers Hornsby'); check('Was he traded away from the Brooklyn Dodgers?', 'Jackie Robinson', 'Mike Piazza'); });
test('trade records with a gap never give a No', () => {
  check('Was he traded to the Yankees?', '', '', 'Willie Mays, Satchel Paige'); // no record of how they reached their Negro Leagues clubs
  const p = who('Jeff Kent'); const h = moves.players[p.id]; assert.equal(h.full, true); const alone = createCatalog({ dataset, teams, difficulty, moves: { ...moves, players: { ...moves.players, [p.id]: { ...h, full: false } } } });
  assert.equal(evaluate(interpret('Was he traded to the Yankees?', alone).query, p, alone), 'unknown'); assert.equal(evaluate(interpret('Was he traded to the Giants?', alone).query, p, alone), 'yes');
  refuse('Was he traded to the Giants for Matt Williams?', 'no_field'); refuse('Was he traded to the Giants or Dodgers?', 'ambiguous').suggestions.forEach(read);
});

test('AL and NL: the whole career, not the main or last club', () => {
  const L = (q, name) => { const r = interpret(q, cat); assert.ok(r.ok, `${q}: ${r.message}`); return evaluate(r.query, who(name), cat); };
  const both = ['Babe Ruth', 'CC Sabathia', 'Ichiro Suzuki']; // Ruth's last 28 games were with the Boston Braves
  for (const [al, nl] of [['Did he play in the AL?', 'Did he play in the NL?'], ['American League?', 'National League?'], ['Was he an American Leaguer?', 'Was he a National Leaguer?'], ['Did he play for an American League team?', 'Did he play for a National League team?']]) {
    for (const n of both) { assert.equal(L(al, n), 'yes', n); assert.equal(L(nl, n), 'yes', n); }
    assert.equal(L(al, 'Al Rosen'), 'yes'); assert.equal(L(nl, 'Al Rosen'), 'no'); assert.equal(L(al, 'Derek Jeter'), 'yes'); assert.equal(L(nl, 'Derek Jeter'), 'no'); assert.equal(L(al, 'Willie Mays'), 'no'); assert.equal(L(nl, 'Willie Mays'), 'yes');
  }
  assert.equal(L('Was he primarily an American League player?', 'Babe Ruth'), 'yes'); assert.equal(L('Was he primarily a National League player?', 'Babe Ruth'), 'no');
  assert.equal(L('Did he debut in the AL?', 'Babe Ruth'), 'yes'); assert.equal(L('Did he finish his career in the National League?', 'Babe Ruth'), 'yes'); assert.equal(L('Did he finish his career in the AL?', 'Babe Ruth'), 'no');
  assert.equal(L('Was he a career American Leaguer?', 'Babe Ruth'), 'no'); assert.equal(L('Was he a career American Leaguer?', 'Al Rosen'), 'yes');
  assert.equal(L('Was he American?', 'Ichiro Suzuki'), 'no'); assert.equal(interpret('Was he an American?', cat).query.type, 'country'); // still a birthplace
});
