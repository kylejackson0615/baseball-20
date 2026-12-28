// Talks to the game server. The answer to the mystery is never in anything this file receives until the game ends.
async function call(method, path, body) {
  let res;
  try { res = await fetch(path, { method, credentials: 'same-origin', headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined }); }
  catch { throw Object.assign(new Error("Can't reach the game server. Check your connection and try again."), { retry: true }); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error ?? 'Something went wrong. Try again.'), { code: data.code, retry: res.status >= 500 || res.status === 409 });
  return data;
}
export const createApi = async () => ({
  config: () => call('GET', '/api/config'), me: () => call('GET', '/api/me'), stats: () => call('GET', '/api/stats'),
  current: () => call('GET', '/api/games/current'), start: (s) => call('POST', '/api/games', s),
  ask: (id, text, actionId) => call('POST', `/api/games/${id}/question`, { text, actionId }),
  guess: (id, text, actionId, unlisted) => call('POST', `/api/games/${id}/guess`, { text, actionId, unlisted }),
  random: (id, _, actionId) => call('POST', `/api/games/${id}/random`, { actionId }), giveUp: (id, _, actionId) => call('POST', `/api/games/${id}/giveup`, { actionId }),
  signUp: (email, password) => call('POST', '/api/auth/signup', { email, password }), signIn: (email, password) => call('POST', '/api/auth/signin', { email, password }),
  signOut: () => call('POST', '/api/auth/signout', {}), claim: () => call('POST', '/api/stats/claim', {}),
});
