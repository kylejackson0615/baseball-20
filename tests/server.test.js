import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../server/app.js';
import { sqliteStore } from '../server/store-sqlite.js';
import { supabaseClient } from '../server/supabase.js';
import { aiInterpreter } from '../server/ai-interpreter.js';
import { cat } from './helpers.js';

const open = []; after(() => open.forEach((s) => s.close()));
async function boot(opts = {}) {
  const store = opts.store ?? sqliteStore(':memory:');
  const app = createApp({ catalog: cat, store, limit: 1000, ...opts }); open.push(app);
  await new Promise((r) => app.listen(0, r)); const base = `http://127.0.0.1:${app.address().port}`;
  const browser = () => {
    const jar = {}; const seen = [];
    const call = async (method, path, body, headers = {}) => {
      const res = await fetch(base + path, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), cookie: Object.entries(jar).map((c) => c.join('=')).join('; '), ...headers }, body: body ? JSON.stringify(body) : undefined });
      for (const c of res.headers.getSetCookie()) { const [k, v] = c.split(';')[0].split('='); if (/Max-Age=0/.test(c)) delete jar[k]; else jar[k] = v; assert.match(c, /HttpOnly; SameSite=Lax/); }
      const t = await res.text(); seen.push(t + JSON.stringify([...res.headers])); let data; try { data = JSON.parse(t); } catch { data = t; } return { status: res.status, data };
    };
    return { jar, seen, call, get: (p) => call('GET', p), post: (p, b, h) => call('POST', p, b ?? {}, h) };
  };
  return { base, store, browser };
}
const easy = { mode: 'classic', category: 'all', difficulty: 'easy' };
const indexOf = (name) => { const pool = cat.pool(easy); return (pool.findIndex((p) => p.name === name) + 0.5) / pool.length; };
const jeter = { random: () => indexOf('Derek Jeter') };
let n = 0; const aid = () => `action-${++n}-xxxx`;
const play = (b, id) => ({ ask: (text, a = aid()) => b.post(`/api/games/${id}/question`, { text, actionId: a }), guess: (text, a = aid()) => b.post(`/api/games/${id}/guess`, { text, actionId: a }) });

test('a full game never exposes the player before the reveal', async () => {
  const { browser } = await boot(jeter); const b = browser();
  await b.get('/'); await b.get('/app.js'); await b.get('/api/config');
  const { data: { game } } = await b.post('/api/games', easy); const g = play(b, game.id);
  for (let y = 1980; y < 1999; y++) await g.ask(`Did he play in ${y}?`);
  await g.ask('Is he good?'); await g.guess('Randy Johnson'); await b.get('/api/games/current'); await b.get('/api/stats'); await b.get('/api/me');
  let r = await g.ask('Is he a catcher?'); assert.equal(r.data.game.status, 'final'); assert.equal(r.data.game.turnsUsed, 20);
  assert.equal((await g.ask('Is he a shortstop?')).data.result.code, 'final');
  assert.doesNotMatch(b.seen.join('\n'), /Jeter|116539|playerId|"key"/i);
  r = await g.guess('Derek Jeter'); assert.equal(r.data.game.status, 'won'); assert.equal(r.data.game.reveal.name, 'Derek Jeter'); assert.match(r.data.game.reveal.photo.url, /116539/);
  assert.equal((await b.get('/api/stats')).data.wins, 1);
});

test('core, data and server files are not served', async () => {
  const { browser } = await boot(); const b = browser();
  for (const p of ['/core/engine.js', '/data/sample/players.json', '/data/difficulty.json', '/server/app.js', '/.env', '/package.json', '/../package.json', '/%2e%2e/package.json', '/constructor']) assert.equal((await b.get(p)).status, 404, p);
});

test('the same request sent many times at once uses one turn', async () => {
  const { browser } = await boot(jeter); const b = browser(); const { data: { game } } = await b.post('/api/games', easy); const g = play(b, game.id);
  const rs = await Promise.all(Array.from({ length: 5 }, () => g.ask('Is he a pitcher?', 'same-action-id')));
  for (const r of rs) { assert.equal(r.status, 200); assert.equal(r.data.result.answer, 'No'); }
  assert.equal((await b.get('/api/games/current')).data.game.turnsUsed, 1);
  await Promise.all([g.ask('Is he a catcher?'), g.ask('Is he a shortstop?')]); assert.equal((await b.get('/api/games/current')).data.game.turnsUsed, 3);
});

test('the final guess cannot be taken twice', async () => {
  const { browser } = await boot(jeter); const b = browser(); const { data: { game } } = await b.post('/api/games', easy); const g = play(b, game.id);
  for (let y = 1960; y < 1980; y++) await g.ask(`Did he play in ${y}?`);
  const rs = await Promise.all([g.guess('Babe Ruth'), g.guess('Derek Jeter')]); assert.equal(rs.filter((r) => r.data.result.accepted).length, 1);
  assert.equal((await b.get('/api/stats')).data.played, 1);
});

test('refresh keeps the game, another browser cannot reach it, replay starts clean', async () => {
  const { browser } = await boot(jeter); const a = browser(); const b = browser();
  const { data: { game } } = await a.post('/api/games', easy); await play(a, game.id).ask('Is he a pitcher?');
  assert.equal((await a.get('/api/games/current')).data.game.history.length, 1);
  assert.equal((await play(b, game.id).ask('Is he a pitcher?')).status, 404); assert.equal((await b.get('/api/games/current')).data.game, null);
  await play(a, game.id).guess('Derek Jeter'); const next = (await a.post('/api/games', easy)).data.game;
  assert.notEqual(next.id, game.id); assert.equal(next.turnsUsed, 0); assert.equal(next.history.length, 0);
});

test('bad requests', async () => {
  const { browser } = await boot(); const b = browser();
  assert.equal((await b.post('/api/games', { ...easy, category: 'teams' })).status, 400);
  assert.equal((await b.post('/api/games', { ...easy, category: 'era', decade: 1870 })).data.code, 'empty_pool');
  assert.equal((await b.post('/api/games', easy, { origin: 'https://evil.example' })).status, 403);
  assert.equal((await b.post('/api/games', easy, { 'content-type': 'text/plain' })).status, 415);
  assert.equal((await b.post('/api/games', { x: 'y'.repeat(9000) })).status, 413);
  assert.equal((await b.post('/api/auth/signin', { email: 'a@b.co', password: 'longenough' })).status, 501);
});

test('random guess and give up on the server', async () => {
  const { browser } = await boot(jeter); const b = browser(); const go = async () => (await b.post('/api/games', easy)).data.game.id;
  let id = await go(); await play(b, id).ask('Is he a pitcher?'); assert.doesNotMatch(b.seen.join(''), /Jeter/);
  let rs = await Promise.all([1, 2, 3].map(() => b.post(`/api/games/${id}/giveup`, { actionId: 'give-up-once' })));
  for (const r of rs) { assert.equal(r.data.game.status, 'lost'); assert.equal(r.data.game.reveal.name, 'Derek Jeter'); assert.match(r.data.game.reveal.photo.url, /116539/); assert.equal(r.data.game.turnsUsed, 1); }
  assert.equal((await b.get('/api/stats')).data.losses, 1);
  id = await go(); const r = await b.post(`/api/games/${id}/random`, { actionId: 'random-once' }); assert.equal(r.data.game.turnsUsed, 1); assert.equal(r.data.game.history[0].type, 'random'); assert.ok(r.data.game.reveal);
  assert.equal((await b.get('/api/stats')).data.played, 2);
  id = await go(); const other = browser(); assert.equal((await other.post(`/api/games/${id}/giveup`)).status, 404); assert.equal((await other.post(`/api/games/${id}/random`)).status, 404);
  assert.equal((await b.post(`/api/games/${id}/guess`, { text: 'Rafael Palmeiro', unlisted: true })).data.game.turnsUsed, 1);
});

// A stand-in for Supabase that answers the exact requests the client makes.
function fakeSupabase() {
  const T = { games: [], results: [] }; const users = {}; const uid = (tok) => Object.values(users).find((u) => u.token === tok);
  const ok = (d, status = 200) => new Response(d === undefined ? '' : JSON.stringify(d), { status });
  const fetchFn = async (url, { method, body, headers }) => {
    const u = new URL(url); const b = body && JSON.parse(body); const tok = headers.authorization?.slice(7);
    if (u.pathname === '/auth/v1/signup' || u.pathname === '/auth/v1/token') {
      if (u.searchParams.get('grant_type') === 'refresh_token') return ok({}, 400);
      if (u.pathname.endsWith('signup')) { if (users[b.email]) return ok({}, 422); const i = Object.keys(users).length + 1; users[b.email] = { id: `00000000-0000-4000-8000-00000000000${i}`, email: b.email, password: b.password, token: `tok${i}` }; }
      const x = users[b.email]; if (!x || x.password !== b.password) return ok({}, 400); return ok({ access_token: x.token, refresh_token: 'r', expires_in: 3600, user: { id: x.id, email: x.email } });
    }
    if (u.pathname === '/auth/v1/user') { const x = uid(tok); return x ? ok({ id: x.id, email: x.email }) : ok({}, 401); }
    if (u.pathname === '/auth/v1/logout') return ok(undefined, 204);
    const name = u.pathname.split('/').at(-1); const service = headers.apikey === 'service';
    let rows = T[name]; if (!service) { if (name !== 'results') return ok({}, 403); rows = rows.filter((r) => r.user_id === uid(tok)?.id); }
    for (const [k, v] of u.searchParams) { if (['select', 'order', 'limit', 'on_conflict'].includes(k)) continue; const [op, ...rest] = v.split('.'); const val = rest.join('.'); rows = rows.filter((r) => (op === 'is' ? r[k] == null : String(r[k]) === val)); }
    if (u.searchParams.get('select') === 'id:state->>playerId') rows = rows.toReversed().slice(0, +u.searchParams.get('limit')).map((r) => ({ id: r.state.playerId }));
    if (method === 'POST') { if (!(name === 'results' && T.results.some((r) => r.game_id === b.game_id))) T[name].push(structuredClone(b)); return ok(undefined, 201); }
    if (method === 'PATCH') { rows.forEach((r) => Object.assign(r, structuredClone(b))); return ok(headers.prefer ? rows : undefined); }
    return ok(structuredClone(rows));
  };
  return { T, fetchFn };
}

test('accounts: sign up, play, claim guest games, and see only your own', async () => {
  const f = fakeSupabase(); const sb = supabaseClient({ url: 'https://x.supabase.co/', anonKey: 'anon', serviceKey: 'service', fetchFn: f.fetchFn });
  const { browser } = await boot({ ...jeter, store: sb.store, auth: sb.auth }); const a = browser(); const b = browser();
  const win = async (x) => { const { data: { game } } = await x.post('/api/games', easy); assert.equal((await play(x, game.id).guess('Derek Jeter')).data.game.status, 'won'); };
  await win(a); assert.equal((await a.get('/api/stats')).data.played, 1);
  assert.equal((await a.post('/api/auth/signup', { email: 'a@example.com', password: 'longenough1' })).data.signedIn, true);
  assert.equal((await a.get('/api/me')).data.guestGames, 1); assert.equal((await a.get('/api/stats')).data.played, 0);
  assert.equal((await a.post('/api/stats/claim')).data.moved, 1); await win(a); assert.equal((await a.get('/api/stats')).data.played, 2); assert.equal((await a.post('/api/stats/claim')).data.moved, 0);
  await b.post('/api/auth/signup', { email: 'b@example.com', password: 'longenough2' }); assert.equal((await b.get('/api/stats')).data.played, 0);
  assert.equal((await b.post('/api/auth/signin', { email: 'a@example.com', password: 'wrongwrong' })).status, 401); assert.equal((await b.post('/api/stats/claim')).data.moved, 0);
  await a.post('/api/auth/signout'); assert.equal((await a.get('/api/me')).data.signedIn, false); assert.equal((await a.get('/api/stats')).data.played, 0);
});

test('the AI helper sees only the question, must pass the normal reader, and always asks first', async () => {
  const sent = []; let reply;
  const ai = aiInterpreter({ apiKey: 'k', catalog: cat, fetchFn: async (_, o) => { sent.push(o.body); return new Response(JSON.stringify({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(reply) }] })); } });
  const { browser } = await boot({ ...jeter, ai }); const b = browser(); const { data: { game } } = await b.post('/api/games', easy); const g = play(b, game.id);
  reply = { status: 'question', question: 'Did he ever play for the Yankees?' }; const r = (await g.ask('Did he ever don the pinstripes for the Yankees?')).data;
  assert.equal(r.result.code, 'confirm'); assert.deepEqual(r.result.suggestions, ['Did he ever play for the Yankees?']); assert.equal(r.game.turnsUsed, 0);
  reply = { status: 'question', question: 'Tell me his name' }; assert.equal((await g.ask('Did he frobnicate?')).data.result.accepted, false);
  reply = { status: 'question', question: 'Did he play for nobody; drop table games?' }; assert.equal((await g.ask('Did he frobnicate twice over?')).data.result.accepted, false);
  assert.doesNotMatch(sent.join(''), /Jeter|116539/); const before = sent.length;
  await g.ask('Was he better than Babe Ruth?'); await g.ask('Is he a pitcher?'); assert.equal(sent.length, before);
});

test('new games avoid your own latest players, for guests, accounts and unfinished games', async () => {
  const f = fakeSupabase(); const sb = supabaseClient({ url: 'https://x.supabase.co/', anonKey: 'anon', serviceKey: 'service', fetchFn: f.fetchFn }); const pool = cat.pool(easy);
  for (const store of [sqliteStore(':memory:'), sb.store]) { // the draw always asks for the first player left
    const { browser } = await boot({ random: () => 0, store }); const names = async (b, n) => { const out = []; for (let i = 0; i < n; i++) { const { data: { game } } = await b.post('/api/games', easy); out.push((await b.post(`/api/games/${game.id}/giveup`)).data.game.reveal.name); } return out; };
    const a = browser(); const b = browser(); const got = await names(a, pool.length); const half = pool.length / 2;
    got.forEach((x, i) => assert.ok(!got.slice(Math.max(0, i - half), i).includes(x), x)); assert.equal((await names(b, 1))[0], got[0]); // someone else's games don't count
    await a.post('/api/games', easy); await a.post('/api/games', easy); const last = await store.recentPlayers(`g:x`, 5); assert.deepEqual(last, []);
    assert.doesNotMatch(a.seen.join(''), /"?recent|playerId/);
  }
});
