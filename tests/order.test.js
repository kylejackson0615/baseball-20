// Confirming typos, and questions about which team came first.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createCatalog } from '../core/catalog.js';
import { describe } from '../core/describe.js';
import { ask } from '../core/engine.js';
import { evaluate } from '../core/evaluator.js';
import { interpret, validateQuery } from '../core/interpreter.js';

const teams = JSON.parse(readFileSync(new URL('../data/teams.json', import.meta.url), 'utf8'));
const T = { mets: 'mlb-121', reds: 'mlb-113', mariners: 'mlb-136', cubs: 'mlb-112', wsox: 'mlb-145', nats: 'mlb-120', dodgers: 'mlb-119', yankees: 'mlb-147', padres: 'mlb-135', rays: 'mlb-139', rangers: 'mlb-140' };
// Invented careers: [year, club, club...] with the clubs of a season in order.
const man = (name, rows, extra = {}) => ({ id: name, mlbId: null, name, legalName: name, bats: 'R', throws: 'R', country: 'USA', primary: 'CF', born: '1970-01-01', positions: { CF: 900 }, positionsComplete: true, awards: {}, postseason: null, worldSeries: null, pitching: [],
  batting: rows.flatMap(([y, ...l]) => [...new Set(l)].sort().map((t) => ({ y, t, G: 50, AB: 200, H: 50, HR: 5 }))), order: Object.fromEntries(rows.filter((r) => r.length > 2).map(([y, ...l]) => [y, l])), active: false, currentTeam: null, difficulty: 'easy', ...extra });
const players = [man('Plain', [[1998, T.padres], [2001, T.rays]]), man('Back', [[1995, T.mariners], [2000, T.reds], [2009, T.mariners]]), man('Swap', [[2003, T.rays, T.padres]]), man('Trip', [[2003, T.padres, T.rays, T.padres]]),
  man('Open', [[2003, T.rays, T.padres]], { order: undefined }), man('One', [[1998, T.padres]]), man('None', [[1998, T.cubs]]), man('Moved', [[1957, T.dodgers], [1958, T.dodgers], [1960, T.yankees]]), man('Capital', [[2003, T.nats], [2006, T.nats]])];
const cat = createCatalog({ dataset: { meta: { id: 't', label: 't', isSample: false, noSuffixes: true, players: players.length, seasons: [1871, 2026], source: 't' }, players }, teams, difficulty: {} });
const q = (t) => { const r = interpret(t, cat); assert.ok(r.ok, `${t}: ${r.code} ${r.message}`); return r.query; };
const a = (t, n) => evaluate(q(t), cat.players.find((p) => p.name === n), cat);

test('many ways of asking which team came first give one query', () => {
  const want = { type: 'teamOrder', team: 'padres', other: 'rays', when2: 'before' };
  for (const t of ['Did he play on the Padres before the Rays?', 'Did he play for the Padres before the Rays?', 'Was he with the Padres before the Rays?', 'Did he play for the Padres prior to joining the Rays?', 'Did he play for the Padres prior to the Rays?', 'Was he a member of the Padres before joining the Rays?', 'Did he play for San Diego Padres before he played for the Tampa Bay Rays?', 'Was he a Padre before he was a Ray?', 'Was he a Padre before being a Ray?', 'Did he play for the Padres earlier than the Rays?', 'Did he play for the Padres and then the Rays?', 'Did he play for the Padres before going to the Rays?', 'Had he played for the Padres before he joined the Rays?', 'Did he leave the Padres before joining the Rays?', 'Did the Padres come before the Rays?', 'Padres before Rays?']) assert.deepEqual(q(t), want, t);
  for (const w of ['before', 'after']) { const x = { ...want, when2: w }; assert.deepEqual(q(describe(x, cat)), x); assert.ok(validateQuery(x, cat)); }
  assert.equal(validateQuery({ ...want, when2: 'x' }, cat) || null, null); assert.equal(validateQuery({ ...want, other: 'padres' }, cat) || null, null);
});
test('the answer follows his seasons, and his order of clubs within one season', () => {
  const x = 'Did he play for the Padres before the Rays?'; const y = 'Did he play for the Rays before the Padres?';
  for (const [n, one, two] of [['Plain', 'yes', 'no'], ['Swap', 'no', 'yes'], ['Trip', 'yes', 'no'], ['One', 'no', 'no'], ['None', 'no', 'no'], ['Open', 'unknown', 'unknown']]) { assert.equal(a(x, n), one, `${n} 1`); assert.equal(a(y, n), two, `${n} 2`); }
});
test('going back to a team later does not change which came first', () => {
  assert.equal(a('Did he play for the Mariners before the Reds?', 'Back'), 'yes'); assert.equal(a('Did he play for the Reds before the Mariners?', 'Back'), 'no');
  assert.equal(a('Did he play for the Mariners after the Reds?', 'Back'), 'yes'); assert.equal(a('Did he play for the Reds after the Mariners?', 'Back'), 'yes'); assert.equal(a('Did he play for the Padres after the Rays?', 'Plain'), 'no');
});
test('franchises that moved: a shared name follows the club, an old name means its own years', () => {
  assert.equal(a('Did he play for the Dodgers before the Yankees?', 'Moved'), 'yes'); assert.equal(a('Did he play for the Brooklyn Dodgers before the Yankees?', 'Moved'), 'yes'); assert.equal(a('Did he play for the Brooklyn Dodgers before the Los Angeles Dodgers?', 'Moved'), 'yes');
  assert.equal(a('Did he play for the Expos before the Nationals?', 'Capital'), 'yes'); assert.equal(a('Did he play for the Nationals before the Expos?', 'Capital'), 'no');
});
test('order questions leave the others alone, and unclear ones ask', () => {
  assert.equal(a('Did he play for the Padres?', 'Plain'), 'yes'); assert.equal(a('Did he play for both the Padres and the Rays?', 'Plain'), 'yes'); assert.equal(a('Did he play for the Padres before 1999?', 'Plain'), 'yes'); assert.equal(a('Did he play for the Rays before 1999?', 'Plain'), 'no'); assert.equal(a('Did he return to the Mariners?', 'Back'), 'yes');
  for (const t of ['Did he play for the Padres before the Padres?', 'Did he play for the Padres before the Rays and Mets?', 'Did he play for the Padres before being traded to the Rays?']) assert.equal(interpret(t, cat).code, 'ambiguous', t);
});
test('a typo costs nothing until confirmed, and is not asked about twice', () => {
  const g = { id: 'g', settings: {}, playerId: 'Plain', status: 'active', turns: 0, history: [], actions: {} };
  const r = ask(g, 'Did he play for the padrs before the rays?', cat); assert.equal(r.code, 'confirm'); assert.deepEqual(r.suggestions, ['Did he play for the Padres before the Rays?']); assert.equal(g.turns, 0); assert.equal(g.history.length, 0);
  assert.equal(ask(g, r.suggestions[0], cat).answer, 'Yes'); assert.equal(g.turns, 1);
  const again = ask(g, 'Did he play for the padrs before the rays?', cat); assert.equal(again.code, 'repeat'); assert.match(again.message, /The answer was Yes/); assert.equal(g.turns, 1);
  for (let i = 0; i < 30; i++) ask(g, 'I she a pitcher', cat); assert.equal(g.turns, 1); assert.equal(g.status, 'active');
});
test('grammar slips are confirmed; correct and casual wording is not', () => {
  for (const [t, s] of [['Did he played for the Mets?', 'Did he play for the Mets?'], ['Is he pitcher?', 'Is he a pitcher?'], ['Is he an pitcher?', 'Is he a pitcher?'], ['Did she play for the Mets?', 'Did he play for the Mets?'], ['Was he play for the Mets?', 'Did he play for the Mets?'], ['Has he play for the Mets?', 'Has he played for the Mets?'], ['Did he won an MVP?', 'Did he win an MVP?'], ['Is he a all star?', 'Is he an All-Star?'], ['Is he in active', 'Is he inactive?'], ['Did he play for the red socks?', 'Did he play for the Red Sox?']]) { const r = interpret(t, cat); assert.equal(r.code, 'confirm', t); assert.deepEqual(r.suggestions, [s], t); assert.ok(interpret(s, cat).ok, s); }
  for (const t of ['is he a pitcher', 'Did he win MVP?', 'Pitcher?', 'Yankees?', 'Did he play for the Phils?', 'Did he win 2 Gold Gloves?', 'He played for the Mets?', 'Is he a Hall of Famer?', 'Was he a lefthanded batter?', 'Did he play in the 90s?', 'Is he retired?', 'Has he won an MVP?']) assert.ok(interpret(t, cat).ok, t);
});
