// How hard a player is to work out, judged inside the category being played. Nothing here decides who belongs to a category; that comes
// only from the games he played. Everyone who belongs gets exactly one of the four levels.
//
// 1. fame(p): how widely known he is. Awards, the Hall of Fame, the value of his seasons and how recent he is, plus a few names that
//    statistics can't explain (data/recognition.json).
// 2. score: for a team, a decade or both, fame counts only as far as he is tied to it, and what he did there counts on its own. So a star
//    who stopped by for a year is harder than a lesser name who was there all decade.
// 3. The category is ranked by that score and cut into four. A bigger category has bigger levels, and none falls under 10 players while
//    the category has 40. A smaller one is split evenly.
export const FLOOR = 10;
const AWARD = { MVP: 12, CY: 11, WSMVP: 4, ROY: 3, AS: 3, SS: 1, GG: 1, WS: 1 };
// Fielding value the batting line doesn't show, in wins per full season.
const SPOT = { C: 1.2, SS: 1, '2B': 0.4, '3B': 0.3, CF: 0.4, LF: -0.4, RF: -0.4, OF: -0.2, '1B': -0.8, DH: -1.2 };
const sum = (l, f) => l.reduce((s, x) => s + f(x), 0);
const curve = (x, half) => (x <= 0 ? 0 : (100 * x) / (x + half));

export function createLevels({ players, years, recognition = {}, now }) {
  const outs = (r) => r.OUTS ?? 0; const singles = (r) => (r.H ?? 0) - (r['2B'] ?? 0) - (r['3B'] ?? 0) - (r.HR ?? 0);
  const onBase = (r) => 0.7 * (r.BB ?? 0) + 0.89 * singles(r) + 1.27 * (r['2B'] ?? 0) + 1.62 * (r['3B'] ?? 0) + 2.1 * (r.HR ?? 0);
  // Every season is compared with its own year, so 1908 and 1998 are on one scale.
  const bat = new Map(); const arm = new Map(); const add = (m, y, a, b) => { const v = m.get(y) ?? [0, 0]; v[0] += a; v[1] += b; m.set(y, v); };
  for (const p of players) { if (p.primary !== 'P') for (const r of p.batting) add(bat, r.y, onBase(r), (r.AB ?? 0) + (r.BB ?? 0)); for (const r of p.pitching) add(arm, r.y, r.ER ?? 0, outs(r)); }
  const long = (y) => (y === 2020 ? 2.7 : y === 1981 ? 1.5 : y === 1994 ? 1.4 : 1);

  // Each season with each club: how much he played (1 is a full season) and what it was worth, in wins.
  const seasons = new Map();
  function seasonsOf(p) {
    if (seasons.has(p)) return seasons.get(p);
    const m = new Map(); const at = (r) => { const k = `${r.t}|${r.y}`; if (!m.has(k)) m.set(k, { t: r.t, y: r.y, played: 0, value: 0, points: 0 }); return m.get(k); };
    for (const r of p.batting) { const s = at(r); const pa = (r.AB ?? 0) + (r.BB ?? 0); if (p.primary === 'P' && pa < 200) continue; const [a, b] = bat.get(r.y) ?? [0, 0]; const share = Math.min(1, ((r.G ?? 0) / 135) * long(r.y)); s.played = Math.max(s.played, share); if (pa) s.value += (((onBase(r) / pa - (b ? a / b : 0.32)) / 1.2) * pa + 0.03 * pa + 0.15 * (r.SB ?? 0)) / 10 + (SPOT[p.primary] ?? 0) * share; }
    for (const r of p.pitching) { const s = at(r); const ip = outs(r) / 3; const [a, b] = arm.get(r.y) ?? [0, 0]; const share = Math.min(1, Math.max(ip / 170, (r.G ?? 0) / 75) * long(r.y)); s.played = Math.min(1, Math.max(s.played, share)); if (ip && p.primary === 'P' || ip > 20) s.value += Math.min(9, (((b ? (a / b) * 27 : 4) * 1.2 - ((r.ER ?? 0) / ip) * 9) * ip) / 90 + 0.05 * (r.SV ?? 0)); }
    const list = [...m.values()]; for (const s of list) s.value *= Math.min(1.5, long(s.y));
    // An award belongs to the club he played most for that season.
    for (const [k, w] of Object.entries(AWARD)) for (const y of p.awards[k] ?? []) { const there = list.filter((s) => s.y === y).sort((a, b) => b.played - a.played)[0]; if (there) there.points += w; }
    seasons.set(p, list); return list;
  }
  const worth = (l) => sum(l, (s) => Math.max(-0.5, s.value) + s.points);

  const known = new Map();
  function fame(p) {
    if (known.has(p)) return known.get(p);
    const l = seasonsOf(p); const last = years(p).at(-1); const best = [...l].sort((a, b) => b.value - a.value).slice(0, 5);
    const age = last >= now - 6 ? 1.35 : last >= 1995 ? 1.2 : last >= 1965 ? 1 : last >= 1930 ? 0.85 : last >= 1900 ? 0.7 : 0.45; // living memory
    const v = (worth(l) + sum(best, (s) => Math.max(0, s.value)) * 0.4 + (p.awards.HOF?.length ? 30 : 0) + sum(l, (s) => s.played) * 0.5) * age + (recognition[p.id] ?? recognition[`mlb-${p.mlbId}`] ?? 0);
    known.set(p, Math.max(0, v)); return known.get(p);
  }

  // `inside` picks the seasons that count for a category. `span` is how many of them make someone fully part of it.
  function score(p, inside, span, pull) {
    const l = seasonsOf(p).filter(inside); const time = sum(l, (s) => s.played); const tie = Math.min(1, time / span) ** 0.75;
    return pull * curve(fame(p), 60) * tie + (1 - pull) * curve(worth(l) + time * 0.5, 30) + tie * 4 + Math.min(1, time) * 0.5;
  }
  // How many players each level gets, easiest first. Expert is everyone else.
  function sizes(n) {
    if (n <= FLOOR * 4) return [0, 1, 2, 3].map((i) => Math.floor((n + 3 - i) / 4));
    const want = [1.05 * Math.sqrt(n), 1.35 * n ** 0.65, 0.95 * n ** 0.82].map((x) => Math.max(FLOOR, Math.round(x)));
    let rest = n - sum(want, (x) => x); for (const i of [2, 1, 0]) if (rest < FLOOR) { const give = Math.min(want[i] - FLOOR, FLOOR - rest); want[i] -= give; rest += give; }
    return [...want, rest];
  }
  // Level by player for one category. `fixed` holds the levels set by hand.
  function assign(list, scoreOf, fixed = () => null) {
    const out = new Map(); const order = list.map((p) => [scoreOf(p), p]).sort((a, b) => b[0] - a[0] || (a[1].id < b[1].id ? -1 : 1)); const cut = sizes(order.length); let i = 0;
    ['easy', 'medium', 'hard', 'expert'].forEach((d, k) => { for (let j = 0; j < cut[k]; j++) out.set(order[i++][1], d); });
    for (const p of list) { const f = fixed(p); if (f) out.set(p, f); }
    return out;
  }
  return { fame, score, sizes, assign, seasonsOf };
}
