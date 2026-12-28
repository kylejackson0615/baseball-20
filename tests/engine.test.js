import test from 'node:test';
import assert from 'node:assert/strict';
import { cat, who } from './helpers.js';
import { ask, giveUp, guess, randomGuess, newGame, publicView, resultOf, checkSettings, MAX_TURNS } from '../core/engine.js';
import { matchName } from '../core/names.js';
import { summarize } from '../core/stats.js';
import { createCatalog } from '../core/catalog.js';

const start = (name) => ({ id: 'g', settings: { mode: 'classic', category: 'all', difficulty: 'easy', decade: null }, playerId: who(name).id, status: 'active', turns: 0, history: [], actions: {}, startedAt: 0, endedAt: null });
const fill = (g, n) => { for (let i = 0; g.turns < n; i++) ask(g, `Did he play in ${1880 + i}?`, cat); };

test('a question and a wrong guess each cost one turn', () => {
  const g = start('Derek Jeter');
  assert.equal(ask(g, 'Is he a pitcher?', cat).answer, 'No'); assert.equal(g.turns, 1);
  assert.equal(guess(g, 'Babe Ruth', cat).correct, false); assert.equal(g.turns, 2); assert.equal(g.status, 'active');
});
test('rejected questions and guesses are free', () => {
  const g = start('Cap Anson');
  for (const q of ['Is he good?', 'Who is he?', 'Is he left-handed?', 'Was he tall?', 'Did he play in the World Series?', '']) assert.equal(ask(g, q, cat).accepted, false);
  for (const n of ['Randy Johnson', 'Anson', 'Zzz Qqq', 'The Big Unit', '']) assert.equal(guess(g, n, cat).accepted, false);
  assert.equal(g.turns, 0); assert.equal(g.history.length, 0);
});
test('a correct guess wins at once', () => {
  const g = start('Derek Jeter'); assert.equal(guess(g, 'derek jeter', cat).correct, true);
  assert.equal(g.status, 'won'); assert.equal(g.turns, 1); assert.equal(ask(g, 'Is he a pitcher?', cat).code, 'over');
});
test('correct on turn 20 wins with no extra guess', () => {
  const g = start('Derek Jeter'); fill(g, 19); guess(g, 'Derek Jeter', cat);
  assert.equal(g.status, 'won'); assert.equal(g.turns, 20); assert.equal(g.history.length, 20);
});
test('a question or a wrong guess on turn 20 leads to one final guess', () => {
  for (const last of [(g) => ask(g, 'Is he a pitcher?', cat), (g) => guess(g, 'Babe Ruth', cat)]) {
    const g = start('Derek Jeter'); fill(g, 19); last(g); assert.equal(g.status, 'final'); assert.equal(g.turns, MAX_TURNS);
    assert.equal(ask(g, 'Is he a catcher?', cat).code, 'final');
    assert.equal(guess(g, 'Randy Johnson', cat).code, 'ambiguous'); assert.equal(g.status, 'final');
    assert.equal(guess(g, 'Willie Mays', cat).correct, false); assert.equal(g.status, 'lost'); assert.equal(g.turns, 20);
    assert.equal(guess(g, 'Derek Jeter', cat).code, 'over');
  }
  const g = start('Derek Jeter'); fill(g, 20); guess(g, 'Derek Jeter', cat); assert.equal(g.status, 'won'); assert.equal(resultOf(g, cat).finalGuess, true);
});
test('the same click twice uses one turn', () => {
  const g = start('Derek Jeter');
  const a = ask(g, 'Is he a pitcher?', cat, { actionId: 'a1' }); const b = ask(g, 'Is he a pitcher?', cat, { actionId: 'a1' });
  assert.deepEqual(a, b); assert.equal(g.turns, 1);
  assert.equal(ask(g, 'Is he a pitcher?', cat, { actionId: 'a2' }).code, 'repeat'); assert.equal(g.turns, 1);
});
test('nothing about the player is visible before the end', () => {
  const g = start('Derek Jeter'); ask(g, 'Is he a pitcher?', cat); guess(g, 'Babe Ruth', cat);
  const text = JSON.stringify(publicView(g, cat)); assert.doesNotMatch(text, /Jeter|116539|playerId/); assert.equal(publicView(g, cat).reveal, null);
  guess(g, 'Derek Jeter', cat); assert.deepEqual(publicView(g, cat).reveal, { name: 'Derek Jeter', photo: null, bref: null });
});
test('name matching', () => {
  const ok = { 'BABE RUTH': 'Babe Ruth', 'felix hernandez': 'Félix Hernández', 'Adrian Beltre': 'Adrian Beltré', 'C.C. Sabathia': 'CC Sabathia', 'cc  sabathia': 'CC Sabathia', 'Ken Griffey, Jr.': 'Ken Griffey Jr.', 'George Herman Ruth': 'Babe Ruth', 'Nolan Ryan': 'Nolan Ryan', 'Randy Johnson (1988)': 'Randy Johnson', 'Tony Gwynn 1982': 'Tony Gwynn' };
  for (const [t, n] of Object.entries(ok)) { const m = matchName(t, cat); assert.equal(m.name, n, `${t}: ${m.message}`); assert.equal(m.id, who(n).id); }
  for (const t of ['Randy Johnson', 'Bob Gibson', 'Joe Wood', 'Ken Griffey', 'Tony Gwynn']) { const m = matchName(t, cat); assert.equal(m.status, 'ambiguous', t); for (const o of m.options) assert.equal(matchName(o, cat).status, 'match', o); }
  for (const t of ['The Bambino', 'Smoky Joe Wood', 'Big Unit', 'Mr. October']) assert.equal(matchName(t, cat).status, 'unknown', t);
  assert.equal(matchName('Ken Griffey Sr.', cat).id, null);
});
test('pools: every difficulty and category works, empty ones say so', () => {
  for (const difficulty of ['easy', 'medium', 'hard', 'expert']) for (const category of ['all', 'hitters', 'pitchers']) {
    const seen = new Set(); for (let i = 0; i < 40; i++) { const { game } = newGame({ category, difficulty }, cat, { id: 'x' }); seen.add(game.playerId); assert.equal(cat.level(cat.byId.get(game.playerId)), difficulty); }
    assert.ok(seen.size > 1);
  }
  assert.equal(newGame({ category: 'era', decade: 1870, difficulty: 'easy' }, cat, { id: 'x' }).code, 'empty_pool');
  assert.ok(checkSettings({ category: 'team', difficulty: 'easy' }, cat).error); assert.ok(checkSettings({ category: 'era', difficulty: 'easy', decade: 1500 }, cat).error);
});
test('difficulty is editable in the data layer', () => {
  const dataset = { meta: cat.meta, players: [who('Babe Ruth')], teams: [] };
  assert.equal(createCatalog({ dataset, teams: [], difficulty: { [who('Babe Ruth').id]: 'expert' } }).pool({ category: 'all', difficulty: 'expert' }).length, 1);
});
test('statistics', () => {
  const r = (won, turns, at, difficulty = 'easy') => ({ won, turns, at, difficulty });
  const s = summarize([r(true, 10, 1), r(true, 6, 2), r(false, 20, 3), r(true, 14, 4, 'hard')]);
  assert.deepEqual([s.played, s.wins, s.losses, s.winPct, s.avgTurns, s.currentStreak, s.longestStreak], [4, 3, 1, 75, 10, 1, 2]);
  assert.equal(s.best[0].turns, 6); assert.equal(s.byDifficulty.hard.wins, 1); assert.equal(summarize([]).winPct, null);
});

const inPool = (name, category, difficulty = 'easy') => ({ ...start(name), settings: { mode: 'classic', category, difficulty, decade: null } });
test('any major leaguer can be guessed, whatever the category or difficulty', () => {
  const g = inPool('Nolan Ryan', 'pitchers');
  for (const [i, n] of ['Derek Jeter', 'Moe Berg', 'Barry Bonds', 'Mickey Mantle', 'Cal Ripken'].entries()) { const r = guess(g, n, cat); assert.equal(r.accepted, true, n); assert.equal(r.correct, false); assert.equal(g.turns, i + 1); assert.equal(g.status, 'active'); }
  assert.equal(guess(g, 'Nolan Ryan', cat).correct, true); assert.equal(g.status, 'won');
  assert.ok(!cat.players.some((p) => p.name === 'Barry Bonds')); // recognised as a name, never the mystery player
});
test('a name outside the loaded list costs a turn only after confirming', () => {
  const g = start('Derek Jeter'); const r = guess(g, 'Wily Mo Pena', cat);
  assert.equal(r.code, 'unknown'); assert.equal(r.canUse, 'Wily Mo Pena'); assert.equal(g.turns, 0);
  assert.equal(guess(g, 'Wily Mo Pena', cat, { unlisted: true }).correct, false); assert.equal(g.turns, 1);
  assert.equal(guess(g, 'wily mo pena', cat, { unlisted: true }).code, 'repeat');
  assert.equal(guess(g, 'Randy Johnson', cat, { unlisted: true }).code, 'ambiguous'); assert.equal(guess(g, 'Pena', cat, { unlisted: true }).code, 'incomplete');
  assert.equal(guess(g, 'Derek Jeter', cat, { unlisted: true }).correct, true);
});
test('a random guess uses a turn and ends the game, right or wrong', () => {
  const pool = cat.pool({ category: 'pitchers', difficulty: 'easy' }); const at = (name) => () => (pool.findIndex((p) => p.name === name) + 0.5) / pool.length;
  let g = inPool('Nolan Ryan', 'pitchers'); ask(g, 'Is he a pitcher?', cat);
  assert.equal(randomGuess(g, cat, { random: at('Sandy Koufax') }).correct, false); assert.equal(g.status, 'lost'); assert.equal(g.turns, 2); assert.equal(g.history.at(-1).type, 'random'); assert.equal(guess(g, 'Nolan Ryan', cat).code, 'over');
  g = inPool('Nolan Ryan', 'pitchers'); assert.equal(randomGuess(g, cat, { random: at('Nolan Ryan') }).correct, true); assert.equal(g.status, 'won'); assert.equal(resultOf(g, cat).random, true);
  assert.equal(summarize([resultOf(g, cat)]).wins, 1); assert.equal(summarize([resultOf(g, cat)]).best.length, 0);
});
test('a random guess draws evenly from the chosen pool and gives nothing away', () => {
  const pool = cat.pool({ category: 'pitchers', difficulty: 'easy' }).map((p) => p.name); const seen = {};
  for (let i = 0; i < 6000; i++) { const g = inPool('Nolan Ryan', 'pitchers'); ask(g, 'Did he play in the 1990s?', cat); randomGuess(g, cat); const n = g.history.at(-1).text; seen[n] = (seen[n] ?? 0) + 1; }
  assert.deepEqual(Object.keys(seen).sort(), [...pool].sort()); // earlier answers don't narrow the draw
  for (const n of pool) assert.ok(Math.abs(seen[n] - 6000 / pool.length) < 200, `${n}: ${seen[n]}`);
  for (let i = 0; i < 200; i++) { const g = inPool('Nolan Ryan', 'pitchers'); guess(g, 'Sandy Koufax', cat); randomGuess(g, cat); assert.notEqual(g.history.at(-1).text, 'Sandy Koufax'); }
});
test('after turn 20 a random guess is the one final guess', () => {
  const g = start('Derek Jeter'); fill(g, 20); assert.equal(g.status, 'final');
  assert.equal(randomGuess(g, cat, { random: () => 0 }).accepted, true); assert.equal(g.turns, 20); assert.ok(['won', 'lost'].includes(g.status)); assert.equal(guess(g, 'Derek Jeter', cat).code, 'over'); assert.equal(randomGuess(g, cat).code, 'over');
});
test('giving up ends the game as a loss and reveals the player', () => {
  for (const n of [0, 5, 20]) {
    const g = start('Derek Jeter'); if (n) fill(g, n);
    assert.equal(giveUp(g, { actionId: 'a' }).accepted, true); assert.deepEqual(giveUp(g, { actionId: 'a' }).gaveUp, true); assert.equal(giveUp(g).code, 'over');
    assert.equal(g.status, 'lost'); assert.equal(g.turns, n); assert.equal(publicView(g, cat).reveal.name, 'Derek Jeter');
    const r = resultOf(g, cat); assert.equal(r.won, false); assert.equal(r.gaveUp, true); assert.equal(summarize([r]).losses, 1);
    assert.equal(guess(g, 'Derek Jeter', cat).code, 'over');
  }
});

test('misspelled names are suggested, never submitted or charged', () => {
  const g = start('Derek Jeter');
  for (const [typed, name] of [['davi dortiz', 'David Ortiz'], ['mike trut', 'Mike Trout'], ['ken grify jr', 'Ken Griffey Jr.'], ['DERICK JETER', 'Derek Jeter'], ['babe rooth', 'Babe Ruth'], ['miketrout', 'Mike Trout'], ['ichiro suzuky', 'Ichiro Suzuki'], ['ken griffy jr.', 'Ken Griffey Jr.'], ['Barry Bond', 'Barry Bonds'], ['vladimr guerrero jr', 'Vladimir Guerrero Jr.']]) {
    const r = guess(g, typed, cat); assert.equal(r.accepted, false, typed); assert.equal(r.code, 'suggest', `${typed}: ${r.message}`); assert.deepEqual(r.options, [name]); assert.equal(r.message, `Did you mean to type “${name}”? No turn used yet.`);
  }
  assert.equal(guess(g, 'davi dortiz', cat).canUse, undefined); assert.equal(guess(g, 'mike trut', cat).canUse, 'mike trut');
  assert.equal(g.turns, 0); assert.equal(g.history.length, 0); assert.equal(g.status, 'active'); // cancelling is simply not sending anything
  assert.equal(guess(g, 'Mike Trout', cat).correct, false); assert.equal(g.turns, 1); assert.equal(g.history[0].text, 'Mike Trout'); // confirmed: one turn
  assert.equal(guess(g, 'derek jetr', cat).code, 'suggest'); assert.equal(g.status, 'active'); // even the right player has to be confirmed
  assert.equal(guess(g, 'Derek Jeter', cat).correct, true); assert.equal(g.status, 'won');
});
test('several close names ask which one, and same-name players still need the year', () => {
  const g = start('Derek Jeter'); const near = guess(g, 'Jose Ramires', cat); assert.equal(near.code, 'suggest'); assert.ok(near.options.includes('José Ramírez'));
  const two = matchName('Bob Gipson', cat); assert.deepEqual(two.options, ['Bob Gibson']); assert.equal(matchName('Bob Gibson', cat).status, 'ambiguous');
  const small = { ...cat, directory: [], byCompact: new Map(), meta: cat.meta }; for (const n of ['Dan Smith', 'Don Smith', 'Den Smith']) { const f = { base: n.toLowerCase(), compact: n.toLowerCase().replace(' ', ''), suffix: null }; small.directory.push({ name: n, debut: null, id: null, listed: f, forms: [f] }); }
  const r = matchName('Dun Smith', small); assert.equal(r.status, 'suggest'); assert.deepEqual(r.options, ['Dan Smith', 'Den Smith', 'Don Smith']); assert.match(r.message, /Which one do you mean/);
  const father = matchName('Vladimir Guerrero', cat); assert.equal(father.status, 'ambiguous'); for (const o of father.options) assert.equal(matchName(o, cat).status, 'match', o);
  assert.equal(guess(g, 'Ken Griffey', cat).code, 'ambiguous'); assert.equal(g.turns, 0);
});
test('suggestions are the same whoever the mystery player is, and give no hint about his pool', () => {
  const seen = new Set();
  for (const p of cat.players.slice(0, 12)) for (const category of ['all', 'pitchers']) { const g = { ...start(p.name), settings: { mode: 'classic', category, difficulty: 'easy', decade: null } }; seen.add(JSON.stringify([guess(g, 'mike trut', cat), guess(g, 'babe rooth', cat), guess(g, 'randy jonson', cat)])); }
  assert.equal(seen.size, 1); assert.doesNotMatch([...seen][0], /easy|medium|hard|expert|pitcher|categor|difficult|sample/i);
});
test('a typo in the final guess does not use it up', () => {
  const g = start('Derek Jeter'); fill(g, 20); assert.equal(guess(g, 'dereck jeter', cat).code, 'suggest'); assert.equal(g.status, 'final'); guess(g, 'Derek Jeter', cat); assert.equal(g.status, 'won'); assert.equal(g.turns, 20);
});
test('nicknames and made-up names are not corrected into someone', () => {
  for (const n of ['The Bambino', 'Big Unit', 'Big Papi', 'Mr. October', 'Zzz Qqq', 'Jeter', 'Santa Claus']) assert.ok(['unknown', 'incomplete'].includes(matchName(n, cat).status), `${n} -> ${JSON.stringify(matchName(n, cat))}`);
});
test('shorthand costs one turn and keeps what was typed; clarifying is free', () => {
  const g = start('Derek Jeter');
  assert.deepEqual(ask(g, 'Yankees?', cat), { accepted: true, answer: 'Yes', read: 'Did he ever play for the Yankees?' }); assert.equal(g.turns, 1);
  assert.deepEqual(publicView(g, cat).history[0], { turn: 1, type: 'question', text: 'Yankees?', answer: 'Yes', read: 'Did he ever play for the Yankees?' });
  assert.equal(ask(g, 'Was he a Yankee?', cat).code, 'repeat'); // the same query in other words
  for (const [t, code] of [['Lefty?', 'ambiguous'], ['Did he play for the Mats?', 'confirm'], ['Did he like beer?', 'unsupported'], ['Was he clutch?', 'opinion'], ['Did he hit a grand slam?', 'no_field'], ['Does he currently play in the AL?', 'inapplicable']]) assert.equal(ask(g, t, cat).code, code, t);
  assert.equal(g.turns, 1); assert.equal(g.history.length, 1);
  assert.equal(ask(g, 'Did he bat left-handed?', cat).answer, 'No'); assert.equal(g.turns, 2); assert.equal(g.history[1].read, undefined);
});

// ---- choosing the mystery player ----
const pools = () => [...['all', 'hitters', 'pitchers'].map((category) => ({ category })), ...cat.decades.map((decade) => ({ category: 'era', decade })), ...cat.franchises.map((t) => ({ category: 'team', team: t.id }))].flatMap((s) => ['easy', 'medium', 'hard', 'expert'].map((difficulty) => ({ ...s, difficulty }))).filter((s) => cat.pool(s).length);
test('every eligible player can come up, and nobody else', () => {
  for (const s of pools()) { const pool = cat.pool(s); const got = pool.map((_, i) => newGame(s, cat, { id: 'x', random: () => (i + 0.5) / pool.length }).game.playerId); assert.deepEqual(got, pool.map((p) => p.id)); }
  for (const s of pools().filter((x) => x.category === 'team')) for (const p of cat.pool(s)) { assert.ok(cat.stints(p).some((x) => x.t === s.team), p.name); assert.equal(cat.level(p), s.difficulty); }
});
test('a player just seen sits out while others are waiting, and the draw stays even', () => {
  for (const s of pools()) { const n = cat.pool(s).length; const seen = []; for (let i = 0; i < 60; i++) { const { game } = newGame(s, cat, { id: 'x', recent: seen }); assert.ok(!seen.slice(0, Math.floor(n / 2)).includes(game.playerId)); seen.unshift(game.playerId); } }
  const s = { category: 'all', difficulty: 'easy' }; const n = {}; let seen = []; for (let i = 0; i < 12000; i++) { const id = newGame(s, cat, { id: 'x', recent: seen }).game.playerId; n[id] = (n[id] ?? 0) + 1; seen = [id, ...seen].slice(0, 200); }
  assert.equal(Object.keys(n).length, 12); for (const v of Object.values(n)) assert.ok(v > 850 && v < 1150, String(v)); // Ruth, Jeter and Johnson no more than anyone else
  const one = { pool: () => [who('Babe Ruth')] }; assert.equal(newGame(s, one, { id: 'x', recent: [who('Babe Ruth').id] }).game.playerId, who('Babe Ruth').id); // nobody else to pick
  assert.ok(newGame(s, cat, { id: 'x', recent: ['gone', null] }).game);
});
