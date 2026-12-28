// Supabase Auth and Postgres over plain HTTPS. The service key stays on this server.
export function supabaseClient({ url, anonKey, serviceKey, fetchFn = fetch }) {
  async function call(path, { method = 'GET', key = anonKey, token, body, headers = {} } = {}) {
    // New-style sb_ keys are not JWTs, so they go only in the apikey header.
    const bearer = token ?? (key.startsWith('sb_') ? null : key);
    const res = await fetchFn(url.replace(/\/$/, '') + path, {
      method, signal: AbortSignal.timeout(10000), body: body === undefined ? undefined : JSON.stringify(body),
      headers: { apikey: key, ...(bearer ? { authorization: `Bearer ${bearer}` } : {}), 'content-type': 'application/json', ...headers },
    });
    const text = await res.text();
    let data = null; try { data = text ? JSON.parse(text) : null; } catch { /* not JSON */ }
    return { ok: res.ok, status: res.status, data };
  }
  const db = (path, opt = {}) => call(`/rest/v1/${path}`, { key: serviceKey, ...opt });
  const must = (r, what) => { if (!r.ok) throw new Error(`Supabase ${what} failed with status ${r.status}`); return r.data; };
  const e = encodeURIComponent;

  const auth = {
    signUp: (email, password) => call('/auth/v1/signup', { method: 'POST', body: { email, password } }),
    signIn: (email, password) => call('/auth/v1/token?grant_type=password', { method: 'POST', body: { email, password } }),
    refresh: (refresh_token) => call('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: { refresh_token } }),
    user: (token) => call('/auth/v1/user', { token }),
    signOut: (token) => call('/auth/v1/logout', { method: 'POST', token }),
  };

  const row = (r) => (r ? { game: r.state, version: r.version } : null);
  const store = {
    kind: 'supabase',
    async createGame(owner, game) {
      must(await db(`games?owner=eq.${e(owner)}&active=eq.true`, { method: 'PATCH', body: { active: false } }), 'game update');
      must(await db('games', { method: 'POST', body: { id: game.id, owner, state: game, version: 1, active: true } }), 'game insert');
    },
    async getGame(owner, id) { return row(must(await db(`games?id=eq.${e(id)}&owner=eq.${e(owner)}&select=state,version`), 'game read')[0]); },
    async currentGame(owner) { return row(must(await db(`games?owner=eq.${e(owner)}&active=eq.true&select=state,version&order=updated_at.desc&limit=1`), 'game read')[0]); },
    // The mystery players of the latest games, newest first, finished or not. Only the server sees this.
    async recentPlayers(owner, n) { return must(await db(`games?owner=eq.${e(owner)}&select=id:state->>playerId&order=updated_at.desc&limit=${n}`), 'game read').map((r) => r.id); },
    async saveGame(owner, game, version) {
      const d = must(await db(`games?id=eq.${e(game.id)}&owner=eq.${e(owner)}&version=eq.${version}`, { method: 'PATCH', headers: { prefer: 'return=representation' }, body: { state: game, version: version + 1, updated_at: new Date().toISOString() } }), 'game save');
      return d.length === 1;
    },
    async addResult({ guestId, userId }, r) {
      must(await db('results?on_conflict=game_id', { method: 'POST', headers: { prefer: 'resolution=ignore-duplicates' }, body: { game_id: r.gameId, guest_id: guestId ?? null, user_id: userId ?? null, data: r, finished_at: new Date(r.at).toISOString() } }), 'result insert');
    },
    // Signed-in users read with their own token, so row level security decides what comes back.
    async results({ guestId, userId, token }) {
      const path = 'results?select=data&order=finished_at.asc&limit=5000';
      const d = userId ? await call(`/rest/v1/${path}`, { token }) : await db(`${path}&guest_id=eq.${e(guestId)}&user_id=is.null`);
      return must(d, 'results read').map((x) => x.data);
    },
    async claimGuest(guestId, userId) { return must(await db(`results?guest_id=eq.${e(guestId)}&user_id=is.null`, { method: 'PATCH', headers: { prefer: 'return=representation' }, body: { user_id: userId } }), 'result claim').length; },
    close() {},
  };
  return { auth, store };
}
