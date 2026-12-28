// Pitching roles, the designated hitter and birthplaces. Real players; expected answers come from their known careers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cat, answer, who, parse } from './helpers.js';
import { createCatalog } from '../core/catalog.js';
import { evaluate } from '../core/evaluator.js';
import { interpret } from '../core/interpreter.js';
import { bornIn, countryOf } from '../core/places.js';
import { ask } from '../core/engine.js';

const teams = JSON.parse(readFileSync(new URL('../data/teams.json', import.meta.url)));
const extra = JSON.parse(readFileSync(new URL('./fixtures/real-players.json', import.meta.url))).players; // Ortiz, Edgar Martinez, Clemente
const ec = createCatalog({ dataset: { meta: { ...cat.meta }, teams: [], players: structuredClone(extra) }, teams, difficulty: {} });
const other = (q, name) => { const r = interpret(q, ec); assert.ok(r.ok, `${q}: ${r.message}`); return evaluate(r.query, ec.players.find((p) => p.name === name), ec); };
const is = (table) => { for (const [q, yes, no = [], rest = {}] of table) { for (const n of yes) assert.equal(answer(q, n), 'yes', `${q} / ${n}`); for (const n of no) assert.equal(answer(q, n), 'no', `${q} / ${n}`); for (const [n, v] of Object.entries(rest)) assert.equal(answer(q, n), v, `${q} / ${n}`); } };

test('starters, relievers and pitchers who did both', () => {
  is([['Was he a starting pitcher?', ['Nolan Ryan', 'Randy Johnson', 'CC Sabathia', 'Babe Ruth', 'Shohei Ohtani', 'Dennis Eckersley'], ['Mariano Rivera', 'Dan Quisenberry', 'Derek Jeter', 'Ichiro Suzuki', 'Pete Browning']], // Rivera made 10 starts in 1,115 games
    ['Was he a relief pitcher?', ['Mariano Rivera', 'Dan Quisenberry', 'Dennis Eckersley', 'Don Mossi'], ['Nolan Ryan', 'Sandy Koufax', 'Mark Grace', 'Ichiro Suzuki']], // Grace and Ichiro each pitched one inning for fun
    ['Did he ever start a game?', ['Mariano Rivera', 'Nolan Ryan', 'Pete Browning'], ['Dan Quisenberry', 'Mark Grace', 'Willie Mays']], ['Did he ever make a relief appearance?', ['Nolan Ryan', 'Ichiro Suzuki', 'CC Sabathia', 'Honus Wagner'], ['Shohei Ohtani', 'Derek Jeter']],
    ['Was he primarily a starting pitcher?', ['Walter Johnson', 'Bob Gibson', 'Joe Nuxhall'], ['Dennis Eckersley', 'Don Mossi', 'Babe Ruth', 'Rick Ankiel']], ['Was he primarily a reliever?', ['Dennis Eckersley', 'Mariano Rivera', 'Don Mossi'], ['Joe Nuxhall', 'Nolan Ryan', 'Hank Aaron']],
    ['Was he both a starter and a reliever?', ['Dennis Eckersley', 'Mariano Rivera'], ['Dan Quisenberry', 'Shohei Ohtani', 'Tony Gwynn']], ['Was he only a reliever?', ['Dan Quisenberry'], ['Mariano Rivera', 'Mark Grace']],
    ['Did he have more starts than relief appearances?', ['Sandy Koufax'], ['Dennis Eckersley', 'Derek Jeter']], ['Did he make at least 100 career starts?', ['Dennis Eckersley', 'Don Mossi'], ['Rick Ankiel', 'Mariano Rivera']], ['Did he record at least 100 career saves?', ['Dennis Eckersley', 'Dan Quisenberry'], ['Don Mossi', 'Nolan Ryan']],
    ['Did he make at least 773 career starts?', ['Nolan Ryan']], ['Did he make at least 774 career starts?', [], ['Nolan Ryan']]]);
});

test('changing roles, and roles in one season or for one team', () => {
  is([['Did he transition from starting to relieving?', ['Dennis Eckersley'], ['Nolan Ryan', 'Dan Quisenberry', 'Sandy Koufax', 'Derek Jeter'], { 'Mariano Rivera': 'unknown' }], // one season of 10 starts, then a career in relief: too thin to call
    ['Did he move from the bullpen to the rotation?', ['Don Mossi', 'Sandy Koufax'], ['Dennis Eckersley', 'CC Sabathia']],
    ['Was he a starting pitcher in 1978?', ['Dennis Eckersley']], ['Was he a relief pitcher in 1990?', ['Dennis Eckersley'], ['Nolan Ryan']], ['Was he a starting pitcher in 1990?', ['Nolan Ryan'], ['Dennis Eckersley']],
    ['Was he a relief pitcher for the Athletics?', ['Dennis Eckersley', 'Joe Nuxhall'], ['Cy Young']], ['Was he a starting pitcher for the Red Sox?', ['Dennis Eckersley', 'Babe Ruth', 'Cy Young'], ['Randy Johnson']], ['Did he ever start a game for the Yankees?', ['Mariano Rivera', 'Babe Ruth'], ['Dennis Eckersley']],
    ['Was he a starting pitcher in 1916?', ['Babe Ruth']], ['Was he a starting pitcher in 1933?', [], ['Babe Ruth']]]); // one start among 137 games
});

test('a missing starts record is never guessed', () => {
  const p = { ...who('Nolan Ryan'), pitching: who('Nolan Ryan').pitching.map(({ GS, ...r }) => r) }; const a = (q) => evaluate(parse(q).query, p, cat);
  for (const q of ['Was he a starting pitcher?', 'Was he primarily a reliever?', 'Did he ever start a game?', 'Did he make at least 100 career starts?', 'Did he transition from starting to relieving?', 'Did he have more starts than relief appearances?']) assert.equal(a(q), 'unknown', q);
  assert.equal(a('Was he a pitcher?'), 'yes');
});

test('designated hitters, from full-time to a single game', () => {
  is([['Was he primarily a designated hitter?', ['Shohei Ohtani'], ['Andrew McCutchen', 'Hank Aaron', 'Derek Jeter', 'Babe Ruth']], // MLB lists McCutchen as a DH now, but he played 1,332 games in center
    ['Was he primarily a center fielder?', ['Andrew McCutchen', 'Willie Mays']], ['Was he a designated hitter?', ['Shohei Ohtani', 'Andrew McCutchen'], ['Mark Grace', 'Hank Aaron', 'Derek Jeter']], ['Did he ever play designated hitter?', ['Mark Grace', 'Hank Aaron', 'Derek Jeter', 'Tony Gwynn'], ['Babe Ruth', 'Willie Mays', 'Nolan Ryan']],
    ['Was he a full-time designated hitter?', ['Shohei Ohtani'], ['Andrew McCutchen', 'Hank Aaron']], ['Did he spend most of his career as a DH?', ['Shohei Ohtani'], ['Mike Trout']],
    ['Did he play both first base and designated hitter?', ['Rod Carew', 'Hank Aaron', 'Mark Grace'], ['Derek Jeter', 'Babe Ruth']], ['Did he ever start a game as a designated hitter?', ['Mark Grace', 'Derek Jeter'], ['Babe Ruth']],
    ['Did he play DH for the Yankees?', ['Derek Jeter', 'Ichiro Suzuki', 'Kenny Lofton'], ['Hank Aaron', 'Babe Ruth']], ['Did he play designated hitter in the American League?', ['Hank Aaron', 'Rod Carew'], ['Tony Gwynn', 'Mark Grace', 'Babe Ruth']], ['Did he play DH in the National League?', ['Tony Gwynn', 'Mark Grace', 'Shohei Ohtani'], ['Hank Aaron']]]);
  for (const n of ['David Ortiz', 'Edgar Martinez']) { assert.equal(other('Was he primarily a designated hitter?', n), 'yes', n); assert.equal(other('Did he play both first base and designated hitter?', n), 'yes', n); assert.equal(other('Was he a full-time designated hitter?', n), 'yes', n); }
  assert.equal(other('Did he ever play third base?', 'Edgar Martinez'), 'yes'); assert.equal(other('Was he primarily a third baseman?', 'Edgar Martinez'), 'no');
});

test('designated hitter by season, on both sides of the 1973 rule', () => {
  is([['Did he play DH in 1975?', ['Hank Aaron', 'Rod Carew'], ['Nolan Ryan']], ['Did he play DH before 1973?', [], ['Hank Aaron', 'Willie Mays', 'Rod Carew']], ['Was he primarily a DH in 1975?', ['Hank Aaron'], ['Rod Carew']], ['Did he play DH in the 1970s?', ['Hank Aaron'], ['Willie Mays']],
    ['Was he primarily a DH in 2009?', ['Ken Griffey Jr.'], ['Derek Jeter']], ['Did he play DH in 2017?', ['Ichiro Suzuki', 'Mike Trout']]]);
  assert.equal(answer('Did he ever start a game as a DH in 2017?', 'Ichiro Suzuki'), 'no'); assert.equal(other('Was he primarily a DH in 1990?', 'Edgar Martinez'), 'unknown'); // his total games that year weren't collected
  const { dh, ...bare } = who('Derek Jeter'); assert.equal(evaluate(parse('Did he play DH for the Yankees?').query, bare, cat), 'unknown'); // no season records: not a No
  const old = { ...who('Babe Ruth') }; delete old.dh; assert.equal(evaluate(parse('Did he play DH for the Yankees?').query, old, cat), 'no'); // the position didn't exist
});

test('nationality words mean birthplace, and the game says so', () => {
  for (const [adj, place] of [['American', 'the United States'], ['Japanese', 'Japan'], ['Dominican', 'the Dominican Republic'], ['Venezuelan', 'Venezuela'], ['Canadian', 'Canada'], ['Cuban', 'Cuba'], ['Puerto Rican', 'Puerto Rico'], ['Mexican', 'Mexico'], ['Korean', 'South Korea'], ['Australian', 'Australia'], ['Panamanian', 'Panama'], ['Dutch', 'the Netherlands']]) {
    const full = `Was he born in ${place}?`; for (const t of [`Is he ${adj}?`, `Was he ${adj}?`, `${adj}?`]) { const r = parse(t); assert.ok(r.ok, `${t}: ${r.message}`); assert.deepEqual(r.query, parse(full).query, t); assert.equal(r.read, full, t); }
  }
  is([['Is he American?', ['Babe Ruth', 'Mike Trout'], ['Ichiro Suzuki', 'Adrian Beltré', 'Mariano Rivera'], { 'Rod Carew': 'unknown' }], ['Is he Japanese?', ['Ichiro Suzuki', 'Shohei Ohtani'], ['Derek Jeter']], ['Is he Dominican?', ['Adrian Beltré'], ['Bobby Abreu']], ['Is he Venezuelan?', ['Bobby Abreu', 'Félix Hernández'], ['Adrian Beltré']], ['Is he Panamanian?', ['Mariano Rivera'], ['Derek Jeter'], { 'Rod Carew': 'unknown' }]]);
  assert.equal(other('Is he Dominican?', 'David Ortiz'), 'yes'); assert.equal(other('Is he American?', 'David Ortiz'), 'no');
  assert.equal(other('Is he American?', 'Edgar Martinez'), 'yes'); assert.equal(other('Is he Puerto Rican?', 'Edgar Martinez'), 'no'); // born in New York, raised in Puerto Rico
  assert.equal(other('Is he Puerto Rican?', 'Roberto Clemente'), 'yes'); assert.equal(other('Is he American?', 'Roberto Clemente'), 'no'); assert.equal(other('Was he born outside the United States?', 'Roberto Clemente'), 'yes');
  assert.equal(parse('Was he an American?').query.country, 'USA'); assert.equal(parse('Was he an American League MVP?').query.type, 'award'); assert.equal(parse('Was he an Indian?').query.type, 'team');
  for (const t of ['Is he African American?', 'Is he Japanese American?', 'Is he Latin American?', 'Is he a Native American?', 'Is he of Japanese descent?', 'Is he an American citizen?']) assert.equal(parse(t).code, 'no_field', t);
  const g = { id: 'g', settings: { mode: 'classic', category: 'all', difficulty: 'easy', decade: null }, playerId: who('Ichiro Suzuki').id, status: 'active', turns: 0, history: [], actions: {}, startedAt: 0, endedAt: null }; assert.equal(ask(g, 'Is he Japanese?', cat).answer, 'Yes'); assert.equal(ask(g, 'Was he born in Japan?', cat).code, 'repeat'); assert.equal(g.turns, 1);
});

test('old borders, vague records and missing birthplaces stay open', () => {
  const at = (country, place, more = {}) => bornIn({ country, ...more }, place);
  assert.equal(at('Austria-Hungary', 'Austria'), 'unknown'); assert.equal(at('Austria-Hungary', 'Japan'), 'no'); assert.equal(at('Russia', 'Ukraine', { born: '1885-01-01' }), 'unknown'); assert.equal(at('Russia', 'Ukraine', { born: '1985-01-01' }), 'no'); assert.equal(at('West Germany', 'Germany'), 'yes');
  assert.equal(at('United Kingdom', 'Scotland'), 'unknown'); assert.equal(at('United Kingdom', 'Scotland', { birthState: 'England' }), 'no'); assert.equal(at('United Kingdom', 'England', { birthState: 'England' }), 'yes'); assert.equal(at('USA', 'England'), 'no'); assert.equal(at('Scotland', 'United Kingdom'), 'yes');
  for (const v of [null, '', 'Unknown', undefined]) { assert.equal(at(v, 'USA'), 'unknown'); assert.equal(at(v, 'Japan'), 'unknown'); }
  assert.equal(at('Freedonia', 'USA'), 'unknown'); // a spelling the app doesn't know
  for (const [raw, name] of [['D.R.', 'Dominican Republic'], ['P.R.', 'Puerto Rico'], ['CAN', 'Canada'], ['Viet Nam', 'Vietnam'], ['Curaçao', 'Curacao'], ['V.I.', 'U.S. Virgin Islands'], ['U.S.A.', 'USA'], ['Holland', 'Netherlands']]) assert.equal(countryOf(raw), name, raw);
});

test('new wording: same meaning, same query; unclear wording asks', () => {
  const same = (...l) => { const a = parse(l[0]).query; for (const t of l.slice(1)) assert.deepEqual(parse(t).query, a, `${t}: ${JSON.stringify(parse(t))}`); };
  same('Was he a relief pitcher?', 'Reliever?', 'Was he a reliever?', 'RP?'); same('Was he a starting pitcher?', 'Starter?', 'SP?'); same('Did he ever make a relief appearance?', 'Did he ever pitch in relief?', 'Did he pitch out of the bullpen?', 'Did he ever relieve?');
  same('Was he primarily a starting pitcher?', 'Did he spend most of his career as a starter?', 'Was he mostly a starter?', 'Was he a career starter?'); same('Was he primarily a designated hitter?', 'Was he mainly a DH?', 'Did he spend most of his career as a DH?'); same('Did he play DH for the Yankees?', 'DH for the Yankees?');
  assert.notDeepEqual(parse('Was he a starting pitcher?').query, parse('Is he a pitcher?').query); assert.notDeepEqual(parse('Did he ever play DH?').query, parse('Was he a DH?').query);
  for (const t of ['Did he do both?', 'Did he start for the Yankees?', 'Is he currently a starting pitcher?', 'Is he currently a DH?']) { const r = parse(t); assert.equal(r.code, 'ambiguous', t); for (const s of r.suggestions) assert.ok(parse(s).ok, s); }
  for (const t of ['Was he a closer?', 'Did he ever start at shortstop?']) assert.equal(parse(t).code, 'no_field', t); { const r = parse('Was he a releiver?'); assert.equal(r.code, 'confirm'); assert.equal(parse(r.suggestions[0]).query.role, 'RP'); }
});

test('comparing starts with relief appearances reads in several wordings', () => {
  for (const q of ['Did he have more starts than relief appearances?', 'Did he make more starts than relief appearances?', 'Did he start more games than he relieved?']) {
    const r = interpret(q, cat); assert.ok(r.ok, q);
    assert.deepEqual(['Sandy Koufax', 'Mariano Rivera'].map((n) => evaluate(r.query, cat.players.find((p) => p.name === n), cat)), ['yes', 'no'], q);
  }
});
