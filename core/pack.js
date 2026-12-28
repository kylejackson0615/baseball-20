// A smaller form of players.json for the browser-only preview: field names are written once, values as lists. Nothing is lost.
const ROWS = ['batting', 'pitching', 'dh', 'posBy']; const NONE = '~'; // a field this player doesn't have
const keysOf = (list) => [...new Set(list.flatMap((o) => Object.keys(o)))];
const flat = (o, keys) => { const v = keys.map((k) => (o[k] === undefined ? NONE : o[k])); while (v.at(-1) === NONE) v.pop(); return v; };
const lift = (v, keys) => { const o = {}; v.forEach((x, i) => { if (x !== NONE) o[keys[i]] = x; }); return o; };

export function pack(d) {
  const rows = Object.fromEntries(ROWS.map((k) => [k, keysOf(d.players.flatMap((p) => p[k] ?? []))])); const fields = keysOf(d.players);
  return { packed: 1, meta: d.meta, teams: d.teams, teamYears: d.teamYears, fields, rows, players: d.players.map((p) => flat({ ...p, ...Object.fromEntries(ROWS.filter((k) => p[k]).map((k) => [k, p[k].map((r) => flat(r, rows[k]))])) }, fields)) };
}
export function unpack(d) {
  if (!d.packed) return d;
  const players = d.players.map((v) => { const p = lift(v, d.fields); for (const k of ROWS) if (p[k]) p[k] = p[k].map((r) => lift(r, d.rows[k])); return p; });
  return { meta: d.meta, teams: d.teams, ...(d.teamYears ? { teamYears: d.teamYears } : {}), players };
}

// Moves as short rows: [date, kind, from, to, details].
export const packMoves = (m) => ({ packed: 1, meta: m.meta, players: Object.fromEntries(Object.entries(m.players).map(([id, h]) => [id, [h.full ? 1 : 0, h.moves.map(({ d, k, f, t, ...x }) => (Object.keys(x).length ? [d, k, f, t, x] : [d, k, f, t]))]])) });
export const unpackMoves = (m) => (m.packed ? { meta: m.meta, players: Object.fromEntries(Object.entries(m.players).map(([id, [full, list]]) => [id, { full: full === 1, moves: list.map(([d, k, f, t, x]) => ({ d, k, f, t, ...x })) }])) } : m);
