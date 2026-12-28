// The HTTP server. The mystery player and every answer stay on this side.
import { createServer } from 'node:http';
import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { ask, checkSettings, giveUp, guess, newGame, randomGuess, publicView, REMEMBER, resultOf } from '../core/engine.js';
import { TEAM_ERAS } from '../core/catalog.js';
import { interpret } from '../core/interpreter.js';
import { summarize } from '../core/stats.js';

const WEB = fileURLToPath(new URL('../web/', import.meta.url));
// Only these files are ever served. core/ and data/ are not reachable.
const FILES = { '/': ['index.html', 'text/html'], '/styles.css': ['styles.css', 'text/css'], '/app.js': ['app.js', 'text/javascript'], '/api-client.js': ['api-client.js', 'text/javascript'], '/config.js': ['config.js', 'text/javascript'] };
const DAY = 86400;
const hash = (s) => createHash('sha256').update(s).digest('hex').slice(0, 32);
class Http extends Error { constructor(status, message, extra) { super(message); this.status = status; this.extra = extra; } }

export function createApp({ catalog, store, auth = null, ai = null, photos = 'mlb', secure = false, trustProxy = false, limit = 120, random = () => randomInt(2 ** 40) / 2 ** 40 }) {
  const photoFor = (p) => (photos === 'mlb' && p.mlbId ? { url: `https://img.mlbstatic.com/mlb-photos/image/upload/w_426,q_auto:best/v1/people/${p.mlbId}/headshot/67/current`, credit: 'MLB' } : p.photo ?? null);
  const view = (g) => publicView(g, catalog, photoFor);
  const open = catalog.open(); const { players: _count, ...about } = catalog.meta; // how many players there are is never sent
  const meta = { ...about, teamEras: TEAM_ERAS, ...(catalog.statusInfo ? { status: catalog.statusInfo } : {}), ...(catalog.hasMoves ? { moves: { to: catalog.movesTo, notice: catalog.movesNotice } } : {}) };

  const hits = new Map();
  function rate(key, max) {
    const now = Date.now(); const h = hits.get(key);
    if (!h || now > h.until) { if (hits.size > 20000) hits.clear(); hits.set(key, { n: 1, until: now + 60000 }); return; }
    if (++h.n > max) throw new Http(429, 'Too many requests. Wait a minute and try again.');
  }

  async function identify(req, res) {
    const jar = Object.fromEntries((req.headers.cookie ?? '').split(';').map((c) => c.trim().split('=')).filter((c) => c.length === 2));
    const set = []; const flags = `Path=/; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`;
    const setCookie = (k, v, age) => { set.push(`${k}=${v}; Max-Age=${age}; ${flags}`); res.setHeader('set-cookie', set); };
    if (!/^[a-f0-9]{48}$/.test(jar.b20_guest ?? '')) { jar.b20_guest = randomBytes(24).toString('hex'); setCookie('b20_guest', jar.b20_guest, 365 * DAY); }
    const me = { guestId: hash(jar.b20_guest), userId: null, email: null, token: null };
    me.startSession = (s) => { setCookie('b20_at', s.access_token, s.expires_in ?? 3600); setCookie('b20_rt', s.refresh_token, 60 * DAY); };
    me.endSession = () => { setCookie('b20_at', '', 0); setCookie('b20_rt', '', 0); };
    if (auth && (jar.b20_at || jar.b20_rt)) {
      let token = jar.b20_at; let r = token ? await auth.user(token) : { ok: false };
      if (!r.ok && jar.b20_rt) {
        const f = await auth.refresh(jar.b20_rt);
        if (f.ok) { token = f.data.access_token; me.startSession(f.data); r = { ok: true, data: f.data.user }; } else if (f.status < 500) me.endSession();
      }
      if (r.ok && r.data?.id) Object.assign(me, { userId: r.data.id, email: r.data.email, token });
    }
    me.owner = me.userId ? `user:${me.userId}` : `guest:${me.guestId}`;
    return me;
  }

  // Read, change, save. If another request saved first, read again and repeat; the action id stops a double charge.
  async function change(me, id, act) {
    for (let i = 0; i < 6; i++) {
      const row = await store.getGame(me.owner, id);
      if (!row) throw new Http(404, 'That game was not found.');
      const { game, version } = row;
      const wasOver = !!game.endedAt;
      const result = act(game);
      if (result.accepted && !(await store.saveGame(me.owner, game, version))) continue;
      if (game.endedAt && (!wasOver || result.accepted)) await store.addResult({ guestId: me.guestId, userId: me.userId }, resultOf(game, catalog));
      return { result, game: view(game) };
    }
    throw new Http(409, 'That game is busy. Try again.');
  }

  const actionId = (b) => (typeof b.actionId === 'string' && /^[\w-]{8,64}$/.test(b.actionId) ? b.actionId : undefined);
  const text = (b) => { if (typeof b.text !== 'string') throw new Http(400, 'Text is required.'); return b.text.slice(0, 400); };
  const credentials = (b) => {
    if (!auth) throw new Http(501, 'Accounts are not set up on this server.');
    const email = String(b.email ?? '').trim(); const password = String(b.password ?? '');
    if (!/^\S+@\S+\.\S+$/.test(email)) throw new Http(400, 'Enter a valid email address.');
    if (password.length < 8 || password.length > 200) throw new Http(400, 'Use a password of at least 8 characters.');
    return [email, password];
  };
  const stats = async (me) => summarize(await store.results(me));
  const account = async (me) => ({ signedIn: !!me.userId, email: me.email, guestGames: me.userId ? (await store.results({ guestId: me.guestId })).length : 0 });

  const routes = {
    'GET /api/config': () => ({ mode: 'server', accounts: !!auth, meta, decades: catalog.decades, franchises: catalog.franchises, open }),
    'GET /api/me': (me) => account(me),
    'GET /api/stats': (me) => stats(me),
    'GET /api/games/current': async (me) => { const r = await store.currentGame(me.owner); return { game: r ? view(r.game) : null }; },
    'POST /api/games': async (me, b) => {
      const s = checkSettings(b, catalog); if (s.error) throw new Http(400, s.error);
      const n = newGame(s.settings, catalog, { id: randomUUID(), random, recent: await store.recentPlayers(me.owner, REMEMBER) });
      if (n.error) throw new Http(409, n.error, { code: n.code });
      await store.createGame(me.owner, n.game);
      return { game: view(n.game) };
    },
    'POST /api/games/:id/question': async (me, b, id) => {
      const t = text(b); const a = actionId(b);
      let interpreted = interpret(t, catalog);
      // Only wording the parser could not read goes to the optional AI interpreter, and only the question is sent.
      if (!interpreted.ok && interpreted.code === 'unsupported' && ai) { rate(`ai:${me.owner}`, 20); interpreted = (await ai(t).catch(() => null)) ?? interpreted; }
      return change(me, id, (g) => ask(g, t, catalog, { actionId: a, interpreted }));
    },
    'POST /api/games/:id/guess': (me, b, id) => { const t = text(b); const a = actionId(b); return change(me, id, (g) => guess(g, t, catalog, { actionId: a, unlisted: b.unlisted === true })); },
    'POST /api/games/:id/random': (me, b, id) => { const a = actionId(b); return change(me, id, (g) => randomGuess(g, catalog, { actionId: a, random })); },
    'POST /api/games/:id/giveup': (me, b, id) => { const a = actionId(b); return change(me, id, (g) => giveUp(g, { actionId: a })); },
    'POST /api/auth/signup': async (me, b) => {
      const r = await auth?.signUp(...credentials(b)) ?? credentials(b);
      if (!r.ok) throw new Http(400, 'That account could not be created. The email may already be in use, or the password may be too weak.');
      if (r.data?.access_token) { me.startSession(r.data); return { signedIn: true }; }
      return { signedIn: false, message: 'Check your email to confirm the account, then sign in.' };
    },
    'POST /api/auth/signin': async (me, b) => {
      const r = await auth?.signIn(...credentials(b)) ?? credentials(b);
      if (!r.ok) throw new Http(401, 'That email and password did not match.');
      me.startSession(r.data); return { signedIn: true };
    },
    'POST /api/auth/signout': async (me) => { if (me.token) await auth.signOut(me.token).catch(() => {}); me.endSession(); return { signedIn: false }; },
    'POST /api/stats/claim': async (me) => { if (!me.userId) throw new Http(401, 'Sign in first.'); return { moved: await store.claimGuest(me.guestId, me.userId) }; },
  };

  async function body(req) {
    if (!/^application\/json\b/.test(req.headers['content-type'] ?? '')) throw new Http(415, 'Send JSON.');
    let s = ''; for await (const c of req) { s += c; if (s.length > 4096) throw new Http(413, 'That request is too large.'); }
    try { const b = JSON.parse(s || '{}'); if (b && typeof b === 'object' && !Array.isArray(b)) return b; } catch { /* below */ }
    throw new Http(400, 'That request could not be read.');
  }

  return createServer(async (req, res) => {
    const send = (status, data) => { res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); res.end(JSON.stringify(data)); };
    res.setHeader('x-content-type-options', 'nosniff'); res.setHeader('referrer-policy', 'same-origin'); res.setHeader('x-frame-options', 'DENY');
    res.setHeader('content-security-policy', "default-src 'self'; img-src 'self' data: https://img.mlbstatic.com; style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; script-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    if (secure) res.setHeader('strict-transport-security', 'max-age=31536000');
    try {
      const path = new URL(req.url, 'http://x').pathname;
      if (path === '/healthz') return send(200, { ok: true });
      if (req.method === 'GET' && Object.hasOwn(FILES, path)) { const [f, type] = FILES[path]; res.writeHead(200, { 'content-type': `${type}; charset=utf-8`, 'cache-control': 'no-cache' }); return res.end(await readFile(WEB + f)); }
      const m = path.match(/^\/api\/games\/([0-9a-f-]{36})\/(question|guess|random|giveup)$/);
      const route = routes[`${req.method} ${m ? `/api/games/:id/${m[2]}` : path}`];
      if (!route) throw new Http(404, 'Not found.');
      if (req.method === 'POST' && req.headers.origin && new URL(req.headers.origin).host !== req.headers.host) throw new Http(403, 'That request came from another site.');
      const ip = (trustProxy && req.headers['x-forwarded-for']?.split(',').at(-1).trim()) || req.socket.remoteAddress;
      rate(`ip:${ip}:${path.startsWith('/api/auth/sign') ? 'auth' : ''}`, path.startsWith('/api/auth/sign') ? 20 : limit * 5);
      const b = req.method === 'POST' ? await body(req) : null;
      const me = await identify(req, res);
      rate(me.owner, limit);
      send(200, await route(me, b, m?.[1]));
    } catch (e) {
      if (!(e instanceof Http)) console.error('Request failed:', req.method, e.message); // never logs the game state
      if (!res.headersSent) send(e.status ?? 500, { error: e instanceof Http ? e.message : 'Something went wrong on the server. Try again.', ...(e.extra ?? {}) });
    }
  });
}
