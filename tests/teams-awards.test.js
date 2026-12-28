// Leagues, divisions, main team and awards by team, checked with real players from different eras.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cat, parse, answer, who } from './helpers.js';
import { evaluate } from '../core/evaluator.js';
import { validateQuery } from '../core/interpreter.js';
import { ask } from '../core/engine.js';

const is = (table) => { for (const [q, name, want] of table) assert.equal(answer(q, name), want, `${q} / ${name}`); };
const snapshots = JSON.parse(readFileSync(new URL('./fixtures/divisions.json', import.meta.url))).seasons;

test('divisions match the league listing for every team in 11 checked seasons', () => {
  let n = 0;
  for (const [y, divs] of Object.entries(snapshots)) for (const [d, ids] of Object.entries(divs)) for (const id of ids) { assert.equal(cat.divisionOf(`mlb-${id}`, +y), d, `${id} in ${y}`); assert.equal(cat.leagueOf(`mlb-${id}`, +y), d.slice(0, 2)); n++; }
  assert.equal(n, 24 * 3 + 26 + 28 * 3 + 30 * 4);
  assert.equal(cat.divisionOf('mlb-144', 1968), ''); // no divisions before 1969
});

test('players in several divisions', () => is([
  ['Has he ever played in the NL East?', 'Randy Johnson', 'yes'], ['Has he ever played in the AL West?', 'Randy Johnson', 'yes'], ['Has he ever played in the NL Central?', 'Randy Johnson', 'yes'], ['Has he ever played in the NL West?', 'Randy Johnson', 'yes'], ['Has he ever played in the AL East?', 'Randy Johnson', 'yes'], ['Has he ever played in the AL Central?', 'Randy Johnson', 'no'],
  ['Has he ever played in the AL East?', 'Derek Jeter', 'yes'], ['Has he ever played in the AL Central?', 'Derek Jeter', 'no'], ['Did he ever play for a team in the National League East?', 'Bobby Abreu', 'yes'], ['Did he play in the AL West in the 1990s?', 'Bobby Abreu', 'no'],
]));

test('teams that changed divisions are judged by the season, not by today', () => is([
  // Braves: NL West 1969-93, NL East since. Brewers: AL East in 1975-76.
  ['Did he play in the NL West?', 'Hank Aaron', 'yes'], ['Did he play in the NL East?', 'Hank Aaron', 'no'], ['Did he play in the AL East?', 'Hank Aaron', 'yes'], ['Did he play in the NL Central?', 'Hank Aaron', 'no'],
  // Astros: NL West in 1991. Cleveland: AL East to 1993, AL Central from 1994.
  ['Did he play in the NL West in 1991?', 'Kenny Lofton', 'yes'], ['Did he play in the AL East in 1993?', 'Kenny Lofton', 'yes'], ['Did he play in the AL Central in 1993?', 'Kenny Lofton', 'no'], ['Did he play in the AL Central in 1994?', 'Kenny Lofton', 'yes'],
  // Astros while Ryan was there were NL West; Twins while Carew was there were AL West; Cubs moved from East to Central under Grace.
  ['Did he play in the NL Central?', 'Nolan Ryan', 'no'], ['Did he play in the NL West?', 'Nolan Ryan', 'yes'], ['Did he play in the AL Central?', 'Rod Carew', 'no'], ['Did he play in the NL East?', 'Mark Grace', 'yes'], ['Did he play in the NL Central?', 'Mark Grace', 'yes'],
  // Before 1969 there were no divisions.
  ['Did he play in the NL Central?', 'Bob Uecker', 'no'], ['Did he play in the AL East?', 'Babe Ruth', 'no'],
]));

test('both leagues, and one league only', () => is([
  ['Did he play in the American League?', 'Hank Aaron', 'yes'], ['Did he play in the National League?', 'Hank Aaron', 'yes'], ['Did he play in the American League?', 'Willie Mays', 'no'], ['Did he play in the National League?', 'Dennis Eckersley', 'yes'],
  ['Did he play in the National League?', 'Babe Ruth', 'yes'], ['Did he play in the National League in the 1920s?', 'Babe Ruth', 'no'], ['Did he play in the National League?', 'Derek Jeter', 'no'],
]));

test('current league and division: active players only', () => {
  is([
    ['Does he currently play in the National League?', 'Shohei Ohtani', 'yes'], ['Does he currently play in the American League?', 'Shohei Ohtani', 'no'], ['Is his current team in the NL West?', 'Shohei Ohtani', 'yes'], ['Did he ever play in the American League?', 'Shohei Ohtani', 'yes'],
    ['Is his current team an American League team?', 'Mike Trout', 'yes'], ['Is he currently on a National League roster?', 'Mike Trout', 'no'], ['Is his current team in the AL East?', 'Mike Trout', 'no'],
    ['Does he currently play in the American League?', 'Derek Jeter', 'inapplicable'], ['Is his current team in the AL East?', 'Mariano Rivera', 'inapplicable'], ['Does he currently play in the National League?', 'Hank Aaron', 'inapplicable'],
    ['Does he currently play in the National League?', 'Andrew McCutchen', 'inapplicable'], ['Is he currently on an American League roster?', 'Andrew McCutchen', 'inapplicable'], // active, no MLB club
  ]);
  const p = { ...who('Mike Trout'), active: null }; delete p.currentTeam;
  assert.equal(evaluate({ type: 'league', league: 'AL', current: true }, p, cat), 'unknown');
  for (const name of ['Derek Jeter', 'Andrew McCutchen']) {
    const g = { id: 'g', settings: {}, playerId: who(name).id, status: 'active', turns: 0, history: [], actions: {} };
    assert.equal(ask(g, 'Does he currently play in the American League?', cat).code, 'inapplicable'); assert.equal(g.turns, 0);
  }
});

test('the team he played most games for', () => is([
  ['Did he play most of his career with the Yankees?', 'Babe Ruth', 'yes'], ['Did he spend the majority of his career with Boston?', 'Babe Ruth', 'no'],
  // Not his first team (Astros) or his last (Mets).
  ['Did he play most of his career with the Phillies?', 'Bobby Abreu', 'yes'], ['Did he play most of his career with the Mets?', 'Bobby Abreu', 'no'], ['Did he play most of his career with the Astros?', 'Bobby Abreu', 'no'],
  ['Did he play more games for the Guardians than any other team?', 'Kenny Lofton', 'yes'], ['Did he play most of his career with the Mariners?', 'Randy Johnson', 'yes'], ['Did he play most of his career with the Diamondbacks?', 'Randy Johnson', 'no'],
  ['Did he play most of his career with the Angels?', 'Nolan Ryan', 'yes'], ['Did he play most of his career with the Astros?', 'Nolan Ryan', 'no'], // 291 games to 282
  // Franchises that moved: the nickname covers both cities, a city name covers only its years.
  ['Was he primarily a Dodger?', 'Sandy Koufax', 'yes'], ['Did he play most of his career with the Los Angeles Dodgers?', 'Sandy Koufax', 'yes'], ['Did he play most of his career with the Brooklyn Dodgers?', 'Sandy Koufax', 'no'],
  ['Did he play most of his career with the Giants?', 'Willie Mays', 'yes'], ['Did he play most of his career with the New York Giants?', 'Willie Mays', 'no'], ['Did he play most of his career with the San Francisco Giants?', 'Willie Mays', 'yes'],
  // Cy Young's Cleveland club was the Spiders, a different franchise from today's Guardians.
  ['Did he play most of his career with Cleveland?', 'Cy Young', 'yes'], ['Did he play most of his career with the Guardians?', 'Cy Young', 'no'], ['Did he play most of his career with the Red Sox?', 'Cy Young', 'no'],
  ['Did he play most of his career with the Yankees?', 'Tony Gwynn', 'no'], ['Was he primarily an Angel?', 'Shohei Ohtani', 'yes'],
]));

test('awards count only for the team he was on that season', () => is([
  ['Did he win an MVP while playing for the Angels?', 'Shohei Ohtani', 'yes'], ['Did he win an MVP with the Dodgers?', 'Shohei Ohtani', 'yes'], ['Did he win Rookie of the Year with the Dodgers?', 'Shohei Ohtani', 'no'], ['Did he win an MVP with the Angels in 2024?', 'Shohei Ohtani', 'no'],
  ['Did he win a Cy Young Award with the Mariners?', 'Randy Johnson', 'yes'], ['Did he win a Cy Young Award with the Diamondbacks?', 'Randy Johnson', 'yes'], ['Did he win a Cy Young Award with the Yankees?', 'Randy Johnson', 'no'], ['Did he win a Cy Young Award with the Astros?', 'Randy Johnson', 'no'], ['Did he win at least 4 Cy Young Awards with the Diamondbacks?', 'Randy Johnson', 'yes'], ['Did he win at least 5 Cy Young Awards with the Diamondbacks?', 'Randy Johnson', 'no'],
  ['Did he win a Cy Young Award with the Yankees?', 'CC Sabathia', 'no'], ['Did he win a Cy Young Award with the Indians?', 'CC Sabathia', 'yes'], ['Did he win an MVP with the Angels?', 'Rod Carew', 'no'], ['Did he win an MVP with the Twins?', 'Rod Carew', 'yes'],
  ['Did he win a Gold Glove while playing for the Reds?', 'Ken Griffey Jr.', 'no'], ['Was he an All-Star with the Reds?', 'Ken Griffey Jr.', 'yes'], ['Did he win a Gold Glove while playing for the Cardinals?', 'Bob Gibson', 'yes'], ['Did he win a Gold Glove with the Rangers?', 'Adrian Beltré', 'yes'], ['Did he win a Gold Glove with the Dodgers?', 'Adrian Beltré', 'no'], ['Did he win a Silver Slugger with the Red Sox?', 'Adrian Beltré', 'yes'],
  ['Did he win an MVP with the New York Giants?', 'Willie Mays', 'yes'], ['Did he win an MVP with the San Francisco Giants?', 'Willie Mays', 'yes'], ['Did he win Rookie of the Year with the Red Sox?', 'Derek Jeter', 'no'], ['Did he win a World Series with the Red Sox?', 'Babe Ruth', 'yes'], ['Did he win the World Series with the Phillies?', 'Bobby Abreu', 'no'],
]));

test('awards by league and division', () => is([
  ['Did he win an award while playing in the National League?', 'Shohei Ohtani', 'yes'], ['Did he win an award while playing in the National League?', 'Derek Jeter', 'no'], ['Did he win an award while playing in the American League?', 'Hank Aaron', 'no'], ['Was he an All-Star in the American League?', 'Hank Aaron', 'yes'],
  ['Was he an American League MVP?', 'Dennis Eckersley', 'yes'], ['Was he a National League MVP?', 'Dennis Eckersley', 'no'], ['Did he win the NL Cy Young?', 'Randy Johnson', 'yes'], ['Did he win the AL Cy Young?', 'Randy Johnson', 'yes'], ['Did he win an MVP while playing in the AL East?', 'Ken Griffey Jr.', 'no'], ['Did he win any major awards?', 'Moe Berg', 'no'],
]));

test('an award in a two-team season is not pinned to either team', () => {
  // Mays was an All-Star in 1972, the season he went from the Giants to the Mets.
  is([['Was he an All-Star with the Mets in 1972?', 'Willie Mays', 'unknown'], ['Was he an All-Star with the Giants in 1972?', 'Willie Mays', 'unknown'], ['Was he an All-Star in the National League in 1972?', 'Willie Mays', 'yes'], ['Was he an All-Star with the Mets?', 'Willie Mays', 'yes'], ['Was he an All-Star with the Yankees in 1972?', 'Willie Mays', 'no']]);
  // If the source says which league gave the award, a trade across leagues is no longer open. (Altered copy of a real record.)
  const p = { ...who('Randy Johnson'), awards: { CY: [1998] } }; delete p._years; delete p._stints;
  const q = { type: 'award', award: 'CY', op: 'gte', n: 1, team: 'mariners' };
  assert.equal(evaluate(q, p, cat), 'unknown'); p.awardLeagues = { CY: { 1998: 'AL' } }; assert.equal(evaluate(q, p, cat), 'yes'); assert.equal(evaluate({ ...q, team: 'astros' }, p, cat), 'no');
});

test('unclear league and division wording is free', () => {
  for (const q of ['Did he play in the East division?', 'Did he play in the West?', 'Is he in the National League?', 'Did he win MVP in the AL for the Yankees?']) { const r = parse(q); assert.equal(r.code, 'ambiguous', q); for (const s of r.suggestions ?? []) assert.ok(parse(s).ok, s); }
  assert.equal(parse('Is he in the Hall of Fame as a Yankee?').code, 'no_field');
  for (const q of [{ type: 'league', league: 'AL', division: 'North' }, { type: 'league', league: 'AA', division: 'East' }, { type: 'league' }, { type: 'mostTeam' }, { type: 'award', award: 'MVP', op: 'gte', n: 1, league: 'XX' }]) assert.equal(validateQuery(q, cat), null, JSON.stringify(q));
});
