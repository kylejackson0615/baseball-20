// Preview only: runs the same game core inside the browser, because the preview host has no server.
// The mystery player is therefore in this browser's memory and storage. The server version keeps it on the server.
import { createCatalog, TEAM_ERAS } from './core/catalog.js';
import { ask, checkSettings, giveUp, guess, newGame, publicView, randomGuess, REMEMBER, resultOf } from './core/engine.js';
import { unpack, unpackMoves } from './core/pack.js';
import { summarize } from './core/stats.js';

const memory = {};
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(`b20:${k}`)) ?? memory[k] ?? d; } catch { return memory[k] ?? d; } };
const save = (k, v) => { memory[k] = v; try { localStorage.setItem(`b20:${k}`, JSON.stringify(v)); } catch { /* storage blocked: this visit only */ } };

export async function createApi() {
  const get = async (p) => { const r = await fetch(p); if (!r.ok) throw new Error('The player data did not load. Reload the page to try again.'); return r.json(); };
  const optional = (p) => fetch(p).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const [dataset, teams, difficulty, recognition, known, moves, status] = await Promise.all([get('./data/players.json').then(unpack), get('./data/teams.json'), get('./data/difficulty.json'), get('./data/recognition.json'), get('./data/known-names.json'), optional('./data/moves.json').then((m) => m && unpackMoves(m)), optional('./data/status.json')]);
  const catalog = createCatalog({ dataset, moves, status, teams, difficulty, recognition: recognition.points, knownNames: known.names });
  const view = (g) => publicView(g, catalog); // no photos: the preview host blocks outside images
  const open = catalog.open(); const { players: _count, ...about } = catalog.meta; const meta = { ...about, teamEras: TEAM_ERAS, ...(catalog.statusInfo ? { status: catalog.statusInfo } : {}), ...(catalog.hasMoves ? { moves: { to: catalog.movesTo, notice: catalog.movesNotice } } : {}) };
  const game = () => { const g = load('game', null); return g && catalog.byId.has(g.playerId) ? g : null; };
  async function change(id, act) {
    const g = game();
    if (!g || g.id !== id) throw new Error('That game was replaced in another tab. Go back to the home screen.');
    const result = act(g); save('game', g);
    if (g.endedAt) { const list = load('results', []); if (!list.some((r) => r.gameId === g.id)) save('results', [...list, resultOf(g, catalog)].slice(-2000)); }
    return { result, game: view(g) };
  }
  return {
    config: async () => ({ mode: 'preview', accounts: false, meta, decades: catalog.decades, franchises: catalog.franchises, open }),
    me: async () => ({ signedIn: false, email: null, guestGames: 0 }),
    stats: async () => summarize(load('results', [])),
    current: async () => ({ game: game() ? view(game()) : null }),
    start: async (s) => {
      const c = checkSettings(s, catalog); if (c.error) throw new Error(c.error);
      const recent = [...new Set([load('game', null)?.playerId, ...load('recent', [])])].filter((x) => x);
      const n = newGame(c.settings, catalog, { id: crypto.randomUUID?.() ?? String(Math.random()).slice(2), recent });
      if (n.error) throw Object.assign(new Error(n.error), { code: n.code });
      save('game', n.game); save('recent', [n.game.playerId, ...recent].slice(0, REMEMBER)); return { game: view(n.game) };
    },
    ask: (id, text, actionId) => change(id, (g) => ask(g, text, catalog, { actionId })),
    guess: (id, text, actionId, unlisted) => change(id, (g) => guess(g, text, catalog, { actionId, unlisted })),
    random: (id, _, actionId) => change(id, (g) => randomGuess(g, catalog, { actionId })),
    giveUp: (id, _, actionId) => change(id, (g) => giveUp(g, { actionId })),
  };
}
