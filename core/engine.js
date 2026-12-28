// Owns the mystery player, the turn count, the history and the final guess. Pure functions over a plain state object.
import { interpret } from './interpreter.js';
import { evaluate } from './evaluator.js';
import { matchName } from './names.js';
import { CATEGORIES, LEVELS, TEAM_ERAS } from './catalog.js';

export const MAX_TURNS = 20;
const NO_DATA = "The data can't settle that one way or the other for this player, so it isn't answered. No turn used. Try another question.";
const NO_STATUS = "His playing status hasn't been confirmed, so it wouldn't be fair to say Yes or No. No turn used. Ask about the years he played instead.";
const UNFINISHED = "That question is about a finished career, so it doesn't apply to this player. No turn used. Ask about his debut team or main team instead.";
const NO_TEAM = "That question needs a player with a current major league team, and it doesn't apply to this one. No turn used. Ask about his whole career instead.";

export function checkSettings(s, catalog) {
  const category = s?.category; const difficulty = s?.difficulty;
  const mode = s?.mode === 'unlimited' ? 'unlimited' : 'classic';
  if (!CATEGORIES.includes(category)) return { error: 'Pick a player category.' };
  if (!LEVELS.includes(difficulty)) return { error: 'Pick a difficulty.' };
  let decade = null;
  if (category === 'era') {
    decade = Number(s.decade);
    if (!catalog.decades.includes(decade)) return { error: 'Pick a decade.' };
  }
  if (category === 'teamera') {
    const team = catalog.franchises.find((t) => t.id === s.team && t.current); decade = Number(s.decade);
    if (!team) return { error: 'Pick a team.' }; if (!TEAM_ERAS.includes(decade)) return { error: 'Pick an era.' };
    return { settings: { mode, category, difficulty, decade, team: team.id, teamName: team.label } };
  }
  if (category === 'team') {
    const team = catalog.franchises.find((t) => t.id === s.team);
    if (!team) return { error: 'Pick a team.' };
    return { settings: { mode, category, difficulty, decade, team: team.id, teamName: team.label } };
  }
  return { settings: { mode, category, difficulty, decade } };
}

// How many of someone's latest games are looked at when avoiding repeats.
export const REMEMBER = 200;

// The mystery player is drawn evenly from everyone who fits the settings: fame, awards and amount of data play no part.
// `recent` is this person's own latest mystery players, newest first. They sit out, up to half of the pool, so nobody comes
// straight back and a small pool still can't be worked out by elimination.
export function newGame(settings, catalog, { id, random = Math.random, now = Date.now(), recent = [] }) {
  const all = catalog.pool(settings); const fits = new Set(all.map((p) => p.id));
  const resting = new Set([...new Set(recent)].filter((r) => fits.has(r)).slice(0, Math.floor(all.length / 2)));
  const pool = all.filter((p) => !resting.has(p.id));
  if (!pool.length) return { error: 'No players match that combination. Change the category, team, decade or difficulty.', code: 'empty_pool' };
  const player = pool[Math.floor(random() * pool.length)];
  return { game: { id, settings, playerId: player.id, status: 'active', turns: 0, history: [], actions: {}, startedAt: now, endedAt: null } };
}

const over = (g) => g.status === 'won' || g.status === 'lost';
const reject = (code, message, extra = {}) => ({ accepted: false, code, message, ...extra });

// actionId makes a repeated click or a retried request return the first result instead of using another turn.
function once(game, actionId, run) {
  if (actionId && game.actions[actionId]) return game.actions[actionId];
  const result = run();
  if (actionId && result.accepted) {
    game.actions[actionId] = result;
    const keys = Object.keys(game.actions);
    if (keys.length > 40) delete game.actions[keys[0]];
  }
  return result;
}

function spendTurn(game, entry) {
  game.turns += 1;
  game.history.push({ turn: game.turns, ...entry });
  if (game.status === 'active' && game.turns >= MAX_TURNS) game.status = 'final';
}

const keyOf = (q) => JSON.stringify(Object.keys(q).sort().map((k) => [k, q[k]]));

export function ask(game, text, catalog, { actionId, interpreted } = {}) {
  return once(game, actionId, () => {
    if (over(game)) return reject('over', 'This game is over.');
    if (game.status === 'final') return reject('final', 'Your 20 turns are used. You have one free final guess.');
    const clean = String(text ?? '').replace(/\s+/g, ' ').trim();
    const r = interpreted ?? interpret(clean, catalog);
    // A typo of something already asked needs no confirmation: the earlier answer is shown again, for free.
    if (r.code === 'confirm' && r.suggestions.length === 1) { const c = interpret(r.suggestions[0], catalog); const h = c.ok && game.history.find((x) => x.key === keyOf(c.query)); if (h) return reject('repeat', `You already asked “${r.suggestions[0]}” The answer was ${h.answer}. No turn used.`); }
    if (!r.ok) return reject(r.code, r.message, { suggestions: r.suggestions });
    const key = keyOf(r.query);
    const before = game.history.find((h) => h.key === key);
    if (before) return reject('repeat', `You already asked that. The answer was ${before.answer}. No turn used.`);
    const v = evaluate(r.query, catalog.byId.get(game.playerId), catalog);
    if (v === 'inapplicable') return reject('inapplicable', ['finishDebut', 'endTeam'].includes(r.query.type) ? UNFINISHED : NO_TEAM);
    if (v === 'unknown') return reject('no_data', ['active', 'rostered'].includes(r.query.type) || r.query.current ? NO_STATUS : NO_DATA);
    const answer = v === 'yes' ? 'Yes' : 'No';
    // Shorthand and fixed typos are kept as typed, with the question they were read as.
    spendTurn(game, { type: 'question', text: clean, answer, key, ...(r.read ? { read: r.read } : {}) });
    return { accepted: true, answer, ...(r.read ? { read: r.read } : {}) };
  });
}

export function guess(game, text, catalog, { actionId, unlisted = false, now = Date.now() } = {}) {
  return once(game, actionId, () => {
    if (over(game)) return reject('over', 'This game is over.');
    let m = matchName(text, catalog);
    // The mystery player is always in the loaded list, so a name outside it can only be a wrong guess.
    // It is charged only after the user confirms, so a typo stays free.
    if ((m.status === 'unknown' || (m.status === 'suggest' && m.words > 1)) && unlisted) m = { status: 'match', id: null, key: `unlisted:${m.name.toLowerCase()}`, name: m.name };
    // A likely misspelling is only suggested. It costs nothing until the user sends the corrected name.
    if (m.status === 'suggest') return reject('suggest', m.message, { options: m.options, ...(catalog.meta.isSample && m.words > 1 && !m.spacing ? { canUse: m.name } : {}) });
    if (m.status === 'unknown') return reject('unknown', m.message, { canUse: m.name });
    if (m.status !== 'match') return reject(m.status, m.message, { options: m.options, hint: m.hint });
    const correct = m.id === game.playerId;
    if (game.status === 'final') {
      game.history.push({ turn: null, type: 'final', text: m.name, correct, key: m.key });
      game.status = correct ? 'won' : 'lost';
      game.endedAt = now;
      return { accepted: true, correct };
    }
    if (!correct && game.history.some((h) => h.type === 'guess' && h.key === m.key)) return reject('repeat', `You already guessed ${m.name}. No turn used.`);
    spendTurn(game, { type: 'guess', text: m.name, correct, key: m.key });
    if (correct) { game.status = 'won'; game.endedAt = now; }
    return { accepted: true, correct };
  });
}

// Names one random player from the chosen pool and ends the game, right or wrong.
// It uses a turn, or the final guess after turn 20. The draw looks only at the pool and the user's own earlier guesses,
// never at the mystery player or the answers so far.
export function randomGuess(game, catalog, { actionId, random = Math.random, now = Date.now() } = {}) {
  return once(game, actionId, () => {
    if (over(game)) return reject('over', 'This game is over.');
    const tried = new Set(game.history.filter((h) => h.type !== 'question').map((h) => h.key));
    const pool = catalog.pool(game.settings).filter((p) => !tried.has(p.id));
    const p = pool[Math.floor(random() * pool.length)];
    const correct = p.id === game.playerId;
    if (game.status === 'active') spendTurn(game, { type: 'random', text: p.name, correct, key: p.id });
    else game.history.push({ turn: null, type: 'random', text: p.name, correct, key: p.id });
    game.status = correct ? 'won' : 'lost';
    game.endedAt = now;
    return { accepted: true, correct };
  });
}

// Ends the game as a loss at any point, including the final-guess state. No turn is used.
export function giveUp(game, { actionId, now = Date.now() } = {}) {
  return once(game, actionId, () => {
    if (over(game)) return reject('over', 'This game is over.');
    game.history.push({ turn: null, type: 'giveup', text: 'Gave up', key: 'giveup' });
    game.status = 'lost';
    game.endedAt = now;
    return { accepted: true, gaveUp: true };
  });
}

// The player's page on Baseball-Reference, by his permanent id there. null when no id is on file: an address is never guessed.
export const brefUrl = (p) => (/^[a-z.'_]{2,9}\d{2}$/.test(p.bbref ?? '') ? `https://www.baseball-reference.com/players/${p.bbref[0]}/${p.bbref}.shtml` : null);

// Everything the player is allowed to see. The mystery player appears only once the game is over.
export function publicView(game, catalog, photoFor = () => null) {
  const done = over(game);
  const p = done ? catalog.byId.get(game.playerId) : null;
  return {
    id: game.id, settings: game.settings, status: game.status, turnsUsed: game.turns, turnsLeft: MAX_TURNS - game.turns,
    history: game.history.map(({ key, ...h }) => h),
    reveal: p ? { name: p.name, photo: photoFor(p), bref: brefUrl(p) } : null,
  };
}

export function resultOf(game, catalog) {
  const { mode, category, difficulty, decade, team } = game.settings;
  return { gameId: game.id, won: game.status === 'won', turns: game.turns, finalGuess: game.history.at(-1)?.type === 'final', random: game.history.at(-1)?.type === 'random', gaveUp: game.history.at(-1)?.type === 'giveup', mode, category, difficulty, decade, ...(team ? { team } : {}), player: catalog.byId.get(game.playerId).name, at: game.endedAt };
}
