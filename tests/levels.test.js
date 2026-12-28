// Difficulty inside each category, on the full player database.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createCatalog, LEVELS, TEAM_ERAS } from '../core/catalog.js';
import { newGame } from '../core/engine.js';
import { createLevels, FLOOR } from '../core/levels.js';
import { loadCatalog } from '../server/data.js';

const cat = loadCatalog('master'); const who = (n) => cat.players.filter((p) => p.name === n).sort((a, b) => cat.years(b).length - cat.years(a).length)[0];
const now = cat.franchises.filter((t) => t.current); const id = (n) => `mlb-${n}`; const te = (n, decade) => ({ category: 'teamera', team: id(n), decade });
const groups = [...['all', 'hitters', 'pitchers'].map((category) => ({ category })), ...cat.decades.map((decade) => ({ category: 'era', decade })), ...cat.franchises.map((t) => ({ category: 'team', team: t.id })), ...now.flatMap((t) => TEAM_ERAS.map((decade) => ({ category: 'teamera', team: t.id, decade })))];

test('every category: four levels that share out everyone who qualifies, 10 or more each when there are 40', () => {
  let empty = 0; const open = cat.open();
  for (const g of groups) {
    const all = cat.pool(g); const by = LEVELS.map((difficulty) => cat.pool({ ...g, difficulty })); const name = JSON.stringify(g);
    assert.equal(by.flat().length, all.length, name); assert.equal(new Set(by.flat()).size, all.length, name); if (!all.length) { empty += 1; assert.equal(g.category, 'teamera'); continue; }
    if (all.length >= 40) assert.ok(by.every((l) => l.length >= FLOOR), name); else { const n = by.map((l) => l.length); assert.ok(Math.max(...n) - Math.min(...n) <= 1 && Math.min(...n) > 1, name); }
    const key = { era: g.decade, team: g.team, teamera: `${g.team}|${g.decade}` }[g.category] ?? g.category; LEVELS.forEach((d, i) => assert.equal(open[d][key] === true, by[i].length > 0, name));
  }
  assert.equal(empty, 14); // Arizona, Colorado, Miami and Tampa Bay before the 1990s; Seattle and Toronto in the 1960s
});
test('the same player is easier or harder depending on his ties to the team and era', () => {
  const is = (n, s, ...want) => assert.ok(want.includes(cat.level(who(n), s)), `${n} ${JSON.stringify(s)} is ${cat.level(who(n), s)}`);
  is('Aaron Judge', te(147, 2020), 'easy'); is('Derek Jeter', { category: 'team', team: id(147) }, 'easy'); is('Ken Griffey Jr.', te(136, 1990), 'easy'); is('Ken Griffey Jr.', te(145, 2000), 'hard', 'expert'); is('Mike Piazza', te(146, 1990), 'hard', 'expert'); is('Babe Ruth', { category: 'team', team: id(144) }, 'hard', 'expert'); is('Manny Ramirez', te(139, 2010), 'hard', 'expert');
  is('Jeff Blauser', te(144, 1990), 'easy', 'medium'); is('Jeff Blauser', { category: 'all' }, 'medium', 'hard'); for (const n of ['Greg Maddux', 'Tom Glavine', 'John Smoltz', 'Chipper Jones']) is(n, te(144, 1990), 'easy'); for (const n of ['Fernando Valenzuela', 'Orel Hershiser', 'Steve Garvey']) is(n, te(119, 1980), 'easy'); for (const n of ['David Ortiz', 'Pedro Martinez', 'Manny Ramirez']) is(n, te(111, 2000), 'easy');
  for (const n of ['Babe Ruth', 'Willie Mays', 'Jackie Robinson', 'Walter Johnson', 'Honus Wagner', 'Shohei Ohtani', 'Satchel Paige']) is(n, { category: 'all' }, 'easy');
});
test('every player in a level comes up, and evenly', () => {
  for (const [t, d] of [[147, 2020], [119, 1980], [111, 2000], [144, 1990], [139, 2020], [118, 1960]]) for (const difficulty of LEVELS) {
    const s = { ...te(t, d), difficulty }; const l = cat.pool(s); const n = new Map(l.map((p) => [p.id, 0])); const fixed = { pool: () => l };
    for (let i = 0; i < l.length * 200; i++) { const k = newGame(s, fixed, { id: 'x' }).game.playerId; n.set(k, n.get(k) + 1); }
    const v = [...n.values()]; assert.ok(Math.min(...v) > 120 && Math.max(...v) < 290, `${t} ${d} ${difficulty}: ${Math.min(...v)} to ${Math.max(...v)}`);
  }
});
test('sizes add up, and a level can be set by hand for one category only', () => {
  const { sizes } = createLevels({ players: [], years: () => [], now: 2026 }); for (let n = 0; n < 3000; n++) { const v = sizes(n); assert.equal(v.reduce((a, b) => a + b, 0), n); assert.ok(v.every((x) => x >= (n >= 40 ? FLOOR : Math.floor(n / 4))), `${n}: ${v}`); }
  const p = who('Aaron Judge'); const some = [p, ...cat.players.slice(0, 200)]; const hand = createCatalog({ dataset: { meta: cat.meta, players: some, teams: [] }, teams: [{ id: 'mlb-147', eras: [{ from: 1903, to: 9999, nicks: ['yankees'], cities: ['new york'] }] }], difficulty: { [`${p.id}@mlb-147|2020`]: 'expert' } });
  assert.equal(hand.level(p, te(147, 2020)), 'expert'); assert.notEqual(hand.level(p, te(147, 2010)), 'expert'); assert.notEqual(hand.level(p), 'expert');
});
