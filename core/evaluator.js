// Answers one allowlisted query about one player: 'yes', 'no', 'unknown',
// or 'inapplicable' when the question can't apply to him, such as one about a current team when he has none.
// Every total is an interval [low, high]. A missing value widens the interval, so a gap never turns into "no".
import { bornIn } from './places.js';
const inWhen = (y, w) => !w || (y >= w.from && y <= w.to);
const test = { gte: (v, n) => v >= n, gt: (v, n) => v > n, lte: (v, n) => v <= n, lt: (v, n) => v < n, eq: (v, n) => v === n };

function decide([lo, hi], op, n) {
  if (op === 'gte') return lo >= n ? 'yes' : hi < n ? 'no' : 'unknown';
  if (op === 'gt') return lo > n ? 'yes' : hi <= n ? 'no' : 'unknown';
  if (op === 'lte') return hi <= n ? 'yes' : lo > n ? 'no' : 'unknown';
  if (op === 'lt') return hi < n ? 'yes' : lo >= n ? 'no' : 'unknown';
  if (op === 'eq') return lo === hi ? (lo === n ? 'yes' : 'no') : n < lo || n > hi ? 'no' : 'unknown';
  return 'unknown';
}
const any = (list) => (list.includes('yes') ? 'yes' : list.includes('unknown') ? 'unknown' : 'no');
const yn = (b) => (b ? 'yes' : 'no');
const add = (a, b) => [a[0] + b[0], a[1] + b[1]];
// Are all these certain facts true? null means unknown.
const allTrue = (list) => (list.some((v) => v === false) ? 'no' : list.some((v) => v === null) ? 'unknown' : yn(list.length > 0));
const moreThan = (a, b) => (a[0] > b[1] ? 'yes' : a[1] <= b[0] ? 'no' : 'unknown');
const sum = (list) => list.reduce(add, [0, 0]);
const cell = (v) => (v === null || v === undefined ? [0, Infinity] : [v, v]);

// "Did he win an award..." means one of these. All-Star, World Series titles and the Hall of Fame are asked about by name.
const ANY_AWARD = ['MVP', 'CY', 'ROY', 'GG', 'SS', 'WSMVP'];
const PITCHING = { W: 1, L: 1, SV: 1, SO: 1, SHO: 1, CG: 1, OUTS: 1, ER: 1, GS: 1, GR: 1 };
// Relief appearances are games pitched that he didn't start.
const val = (r, stat) => (stat === 'GR' ? (r.G == null || r.GS == null ? null : r.G - r.GS) : r[stat]);

// Pitching roles. "Was he a starting pitcher?" needs a quarter of his pitching games in that role, or more games there than in the
// other one. "Primarily" needs more than half. A position player who pitched now and then has no pitching role.
export const ROLE_SHARE = 0.25;
// A season counts toward a change of roles only if he pitched in at least this many games.
export const ROLE_GAMES = 5;
// Shortest season that counts for a single-season rate question.
export const minAtBats = (y) => (y === 2020 ? 110 : y < 1884 ? 150 : 300);
export const minOuts = (y) => (y === 2020 ? 120 : 300);

export function evaluate(q, p, cat) {
  // Early players whose postseason records are missing: nothing about World Series titles can be ruled out.
  const wsBlank = p.worldSeries === null && !p.awards.WS;
  const inTeam = (refs) => (r) => !refs || refs.some((x) => x.id === r.t && r.y >= x.from && r.y <= x.to);
  const refs = q.team ? cat.resolveTeam(q.team) : null;
  if (q.team && !refs) return 'unknown';
  const keep = (r) => inWhen(r.y, q.when) && inTeam(refs)(r);

  // Season-by-season intervals for a counting stat, already filtered by year and team.
  function seasons(stat) {
    const by = new Map();
    const put = (y, v) => by.set(y, by.has(y) ? add(by.get(y), v) : v);
    if (stat === 'G') {
      const m = new Map();
      for (const r of p.batting.filter(keep)) m.set(`${r.y}|${r.t}`, { b: r.G });
      for (const r of p.pitching.filter(keep)) m.set(`${r.y}|${r.t}`, { ...m.get(`${r.y}|${r.t}`), p: r.G });
      // Games as a pinch runner can be missing for pitchers with no batting line.
      for (const [k, v] of m) put(+k.split('|')[0], v.b !== undefined ? [Math.max(v.b, v.p ?? 0), Math.max(v.b, v.p ?? 0)] : [v.p, v.p + 5]);
      return by;
    }
    const list = PITCHING[stat] ? p.pitching : p.batting;
    for (const r of list.filter(keep)) put(r.y, cell(val(r, stat)));
    if (PITCHING[stat] && p.pitchingCareer) put('unknown season', [0, val(p.pitchingCareer, stat) ?? Infinity]);
    return by;
  }
  const total = (stat) => [...seasons(stat).values()].reduce(add, [0, 0]);
  const careerTotal = (stat) => (PITCHING[stat] && p.pitchingCareer && !q.when && !q.team ? cell(val(p.pitchingCareer, stat)) : total(stat));

  switch (q.type) {
    case 'team': {
      if (q.current) {
        if (p.active === false) return 'no';
        if (p.active == null || p.currentTeam === undefined) return 'unknown';
        return yn(refs.some((x) => x.id === p.currentTeam && x.to >= 9999));
      }
      const st = cat.stints(p).filter((s) => inWhen(s.y, q.when));
      if (q.only) return yn(st.length > 0 && st.every(inTeam(refs)));
      return yn(st.some(inTeam(refs)));
    }
    case 'teamCount': return decide(cell(new Set(cat.stints(p).map((s) => s.t)).size), q.op, q.n);
    case 'mostTeam': return q.unit === 'seasons' ? mostOf((s) => inTeam(refs)(s), (s) => s.t, 'seasons') : mostGames();
    case 'teams': {
      const n = q.teams.filter((t) => { const x = cat.resolveTeam(t); return cat.stints(p).some((s) => inWhen(s.y, q.when) && inTeam(x)(s)); }).length;
      return yn(q.mode === 'any' ? n > 0 : q.mode === 'one' ? n === 1 : n === q.teams.length);
    }
    case 'teamSeasons': { // a season counts once per franchise, however many times he came and went that year
      const by = new Map(); for (const s of cat.stints(p)) if (inWhen(s.y, q.when) && inTeam(refs)(s)) { const k = refs ? 'team' : s.t; if (!by.has(k)) by.set(k, new Set()); by.get(k).add(s.y); }
      return decide(cell(Math.max(0, ...[...by.values()].map((v) => v.size))), q.op, q.n);
    }
    case 'teamYear': { // on the club in a season it did this, whether or not he played in October
      const c = { post: 'P', div: 'D', pennant: 'L', wsp: 'S', ws: 'W' }[q.did]; const open = { div: 'd', ws: 'n' }[q.did];
      // A season newer than the team records is passed over, as it is for everyone else who may have played it.
      return any(cat.stints(p).filter((s) => keep(s) && s.y <= cat.meta.seasons[1]).map((s) => { const f = cat.teamYear(s.t, s.y); return f === null ? 'unknown' : f.includes(c) ? 'yes' : open && f.includes(open) ? 'unknown' : 'no'; }));
    }
    case 'postseasonTeams': { const v = q.teams.map((t) => october(cat.resolveTeam(t))); return q.mode === 'any' ? any(v) : v.includes('no') ? 'no' : v.includes('unknown') ? 'unknown' : 'yes'; }
    case 'teamOrder': return teamOrder();
    case 'returned': return returned();
    case 'move': return moved();
    case 'places': return allTrue(q.places.map((pl) => anyIn(pl)));
    case 'placeCount': return decide(placeCount(q.kind), q.op, q.n);
    case 'mostPlace': return mostOf((s) => cat.inPlace(s.t, s.y, q.league, q.division), (s) => bucket(s, q.division ? 'division' : 'league'), q.unit);
    case 'share': return share((s) => (refs ? inTeam(refs)(s) : cat.inPlace(s.t, s.y, q.league, q.division)));
    case 'topShare': { // more than half his games in some single league or division
      const all = appearances(); const names = [...new Set(all.map((s) => bucket(s, q.kind)))].filter((b) => b);
      return any(names.map((b) => moreThan(sum(all.filter((s) => bucket(s, q.kind) === b).map((s) => s.g)), sum(all.filter((s) => bucket(s, q.kind) !== b).map((s) => s.g)))));
    }
    case 'moreGames': {
      const total = (side) => { const x = side.team ? cat.resolveTeam(side.team) : null; let v = [0, 0]; for (const s of weigh(q.unit, (e) => (x ? inTeam(x)(e) : cat.inPlace(e.t, e.y, side.league, side.division)))) v = add(v, s); return v; };
      return moreThan(total(q.a), total(q.b));
    }
    case 'debutMost': return same(debutTeams().map((id) => mostById(id)));
    case 'endTeam': { // his first or last club
      if (q.at === 'last' && p.active !== false) return p.active ? 'inapplicable' : 'unknown';
      const y = q.at === 'debut' ? cat.years(p)[0] : cat.years(p).at(-1);
      return same((q.at === 'debut' ? debutTeams() : finalTeams()).map((t) => { const v = refs ? inTeam(refs)({ t, y }) : cat.inPlace(t, y, q.league, q.division); return v === null ? 'unknown' : yn(v); }));
    }
    case 'finishDebut': {
      if (p.active === true) return 'inapplicable'; // he hasn't finished
      if (p.active == null) return 'unknown';
      return same(debutTeams().flatMap((a) => finalTeams().map((b) => yn(a === b))));
    }
    case 'league': {
      if (q.current) {
        if (p.active === false || (p.active && p.currentTeam === null)) return 'inapplicable';
        if (p.active == null || p.currentTeam === undefined) return 'unknown';
        const now = cat.inPlace(p.currentTeam, cat.meta.seasons[1], q.league, q.division);
        return now === null ? 'unknown' : yn(now);
      }
      if (q.only) return allTrue(cat.stints(p).filter((s) => inWhen(s.y, q.when)).map((s) => cat.inPlace(s.t, s.y, q.league, q.division)));
      return any(cat.stints(p).filter((s) => inWhen(s.y, q.when)).map((s) => { const v = cat.inPlace(s.t, s.y, q.league, q.division); return v === null ? 'unknown' : yn(v); }));
    }
    case 'role': {
      if (q.role === 'pitcher') return yn(cat.isPitcher(p));
      if (!p.positionsComplete && cat.isPitcher(p) && !cat.isHitter(p)) return 'unknown';
      return yn(q.role === 'hitter' ? cat.isHitter(p) : cat.isHitter(p) && cat.isPitcher(p));
    }
    case 'position': return position(q, p, cat);
    case 'bats': return p.bats ? yn(p.bats === q.hand) : 'unknown';
    case 'throws': return p.throws ? (p.throws === 'S' ? 'unknown' : yn(p.throws === q.hand)) : 'unknown';
    case 'award': {
      if (q.award === 'WS' && wsBlank) return 'unknown';
      return decide(awardTotal(q.award, refs || q.league ? (s) => (refs ? inTeam(refs)(s) : true) && (q.league ? cat.inPlace(s.t, s.y, q.league, q.division) : true) : null), q.op, q.n);
    }
    case 'awardBoth': {
      const v = ['AL', 'NL'].map((l) => decide(awardTotal(q.award, (s) => cat.inPlace(s.t, s.y, l)), 'gte', 1));
      return v.includes('no') ? 'no' : v.includes('unknown') ? 'unknown' : 'yes';
    }
    case 'awardRun': if (q.award === 'WS' && wsBlank) return 'unknown'; return any(codes(q.award).map((a) => { // the same award in back-to-back seasons
      const sure = new Set(p.awards[a] ?? []); const open = new Set([...sure, ...(p.awardsMaybe?.[a] ?? [])]);
      return any([...open].map((y) => (sure.has(y) && sure.has(y + 1) ? 'yes' : open.has(y + 1) ? 'unknown' : 'no')));
    }));
    case 'awardTeams': { // how many franchises he won it with
      if (q.award === 'WS' && wsBlank) return 'unknown';
      const sure = new Set(); let open = 0;
      const clubs = (y) => [...new Set(cat.stints(p).filter((s) => s.y === y).map((s) => s.t))];
      const list = codes(q.award).flatMap((a) => (p.awards[a] ?? [])); const split = [];
      for (const y of list) { const c = clubs(y); if (c.length === 1) sure.add(c[0]); else split.push(c); }
      for (const c of [...split, ...codes(q.award).flatMap((a) => (p.awardsMaybe?.[a] ?? []).map(clubs))]) if (c.some((t) => !sure.has(t)) || !c.length) open += 1;
      const certain = Math.max(sure.size, split.length ? 1 : 0);
      return decide([certain, sure.size + open], q.op, q.n);
    }
    case 'awardDebut': return same(debutTeams().map((id) => decide(awardTotal(q.award, (s) => (s.t === id) === q.same), 'gte', 1)));
    case 'sameSeason': return sameSeason();
    case 'compare': {
      if (q.scope === 'career') return moreThan(careerTotal(q.a), careerTotal(q.b));
      const a = seasons(q.a); const b = seasons(q.b);
      return any([...new Set([...a.keys(), ...b.keys()])].map((y) => moreThan(a.get(y) ?? [0, 0], b.get(y) ?? [0, 0])));
    }
    case 'age': return age();
    case 'decadeCount': return decide(cell(new Set(cat.years(p).map((y) => Math.floor(y / 10))).size), q.op, q.n);
    case 'led': return decide(ledCount(), q.op, q.n);
    case 'feat': {
      if (!p.feats || !cat.hasFeat(q.feat)) return 'unknown';
      const lo = (p.feats[q.feat] ?? []).filter((y) => inWhen(y, q.when)).length;
      return decide([lo, lo + (p.featsMaybe?.[q.feat] ?? []).filter((y) => inWhen(y, q.when)).length], q.op, q.n);
    }
    case 'postPitch': { const g = p.postPitch?.[q.series]; return g == null ? 'unknown' : yn(g > 0); }
    case 'wsHR': return p.wsHR == null ? 'unknown' : decide(cell(p.wsHR), q.op, q.n);
    case 'postseason': {
      if (refs) return october(refs);
      const ys = q.series === 'WS' ? p.worldSeries : p.postseason?.map((s) => s[0]);
      if (!ys) return 'unknown';
      return yn(ys.some((y) => inWhen(y, q.when)));
    }
    case 'postseasonHR':
      if (!p.postseason) return 'unknown';
      return decide(p.postseason.filter((s) => inWhen(s[0], q.when)).reduce((a, s) => add(a, cell(s[2])), [0, 0]), q.op, q.n);
    case 'stat': {
      if (q.stat === 'AVG' || q.stat === 'ERA') return rate(q);
      if (q.stat === 'IP') {
        const o = { ...q, stat: 'OUTS', n: q.n * 3 };
        return o.scope === 'career' ? decide(careerTotal('OUTS'), o.op, o.n) : seasonAny(o);
      }
      return q.scope === 'career' ? decide(careerTotal(q.stat), q.op, q.n) : seasonAny(q);
    }
    case 'combo': {
      const hr = seasons('HR'); const sb = seasons('SB');
      return any([...hr.keys()].map((y) => {
        const a = decide(hr.get(y), 'gte', q.hr); const b = decide(sb.get(y), 'gte', q.sb);
        return a === 'no' || b === 'no' ? 'no' : a === 'yes' && b === 'yes' ? 'yes' : 'unknown';
      }));
    }
    case 'played': return yn(cat.years(p).some((y) => inWhen(y, q.when)));
    case 'debut': return yn(inWhen(cat.years(p)[0], q.when));
    case 'lastYear': return p.active === false || cat.years(p).at(-1) < cat.meta.seasons[1] - 1 ? yn(inWhen(cat.years(p).at(-1), q.when)) : p.active ? 'no' : 'unknown';
    case 'active': return p.active == null ? 'unknown' : yn(p.active === q.value);
    case 'rostered': return p.active === false ? yn(!q.value) : p.active == null || p.currentTeam === undefined ? 'unknown' : yn((p.currentTeam !== null) === q.value);
    case 'seasons': return decide(cell(cat.years(p).length), q.op, q.n);
    case 'country': {
      const v = bornIn(p, q.country); return v === 'unknown' || !q.not ? v : v === 'yes' ? 'no' : 'yes';
    }
    case 'pitchRole': return pitchRole();
    case 'roleBoth': { const { SP, RP } = roleGames(scoped); return SP[1] === 0 || RP[1] === 0 ? 'no' : SP[0] > 0 && RP[0] > 0 ? 'yes' : 'unknown'; }
    case 'roleShift': return roleShift();
    case 'dh': return designated();
    case 'positions': { const v = q.positions.map((pos) => position({ pos, mode: 'ever' }, p, cat)); return v.includes('no') ? 'no' : v.includes('unknown') ? 'unknown' : 'yes'; }
    default: return 'unknown';
  }

  // ---- October, by club ----
  // The club he played for that October. The record names it when his regular season doesn't settle it.
  function octoberClub(y) { if (p.postTeam?.[y]) return p.postTeam[y]; const c = clubsIn(y); return c.length === 1 ? c[0] : null; }
  function october(x) {
    const ys = q.series === 'WS' ? p.worldSeries : p.postseason?.map((s) => s[0]); if (!ys) return 'unknown';
    return any(ys.filter((y) => inWhen(y, q.when)).map((y) => { const t = octoberClub(y); return t ? yn(inTeam(x)({ t, y })) : any(clubsIn(y).map((c) => (inTeam(x)({ t: c, y }) ? 'unknown' : 'no'))); }));
  }

  // ---- trades, signings and other moves ----
  // Records run to 2021. A No needs a history that explains every club he played for, and a career or period inside the records.
  function history() {
    const h = cat.movesOf(p); const last = cat.movesTo;
    return { list: h?.moves ?? [], full: !!h?.full && (cat.years(p).at(-1) <= last || (q.when && q.when.to <= last)) };
  }
  // A winter deal can fall on either side of a move to a new city, so a year of slack is allowed at each end of a club's span.
  function clubFits(id, y, x) { return !!id && x.some((r) => r.id === id && y >= r.from - 1 && y <= r.to + 1); }
  function moved() {
    if (q.kind === 'draft' && cat.years(p)[0] < 1965) return decide([0, 0], q.op, q.n); // there was no amateur draft before 1965
    // The draft comes before a first game, so what happened after his debut can't open the question again.
    const { list, full: whole } = history(); const early = ['draft', 'amateur'].includes(q.kind) && cat.years(p)[0] <= cat.movesTo && (!!cat.movesOf(p)?.full || (q.kind === 'draft' && list.some((m) => m.k === 'draft' && !m.unsigned && !m.open)));
    const full = whole || early; const fromRefs = q.from ? cat.resolveTeam(q.from) : null;
    const kinds = { signAny: ['sign', 'amateur'], leftFA: ['granted'] }[q.kind] ?? [q.kind]; let lo = 0; let hi = 0;
    list.forEach((m, i) => {
      const y = +m.d.slice(0, 4); if (!(inWhen(y, q.when) || (m.a && (inWhen(y - 1, q.when) || inWhen(y + 1, q.when)))) || !(kinds.includes(m.k) || m.k === 'any')) return;
      if (refs && !clubFits(q.dir === 'to' ? m.t : m.f, y, refs)) return; if (fromRefs && !clubFits(m.f, y, fromRefs)) return;
      if (q.round && m.r !== q.round) return; if (q.pick && !(m.r === 1 && m.n === q.pick)) return; if ((q.round || q.pick) && m.x) return;
      let sure = !m.open && m.k !== 'any' && !(m.a && q.when && !(inWhen(y - 1, q.when) && inWhen(y + 1, q.when))); // an approximate year still settles a wide period
      if (q.kind === 'leftFA') { // he left only if the next club to sign him was a different one
        const next = list.slice(i + 1).find((v) => v.t && !v.open); if (next && next.t === m.f) return; if (!next) sure = false;
      }
      hi += 1; if (sure) lo += 1;
    });
    return decide([lo, full ? hi : Infinity], q.op, q.n);
  }
  function returned() {
    const st = cat.stints(p); const mine = (id, y) => !refs || inTeam(refs)({ t: id, y });
    if (!q.traded && cat.years(p).every((y) => clubsIn(y).length === 1 || p.order?.[y])) { // his clubs in order, season by season
      const seq = cat.years(p).flatMap((y) => (p.order?.[y] ?? clubsIn(y)).map((t) => ({ t, y }))).filter((s, i, a) => !i || a[i - 1].t !== s.t);
      return yn(seq.some((s, i) => mine(s.t, s.y) && seq.slice(0, i).some((b) => b.t === s.t)));
    }
    if (!q.traded) return any([...new Set(st.map((s) => s.t))].map((id) => {
      const ys = st.filter((s) => s.t === id).map((s) => s.y); if (!ys.some((y) => mine(id, y))) return 'no'; const [a, z] = [Math.min(...ys), Math.max(...ys)]; const away = st.filter((s) => s.t !== id).map((s) => s.y);
      // Away for a whole season in between is certain. A change inside his first or last season with the club leaves the order open.
      if (away.some((y) => y > a && y < z && !ys.includes(y))) return 'yes';
      return z > a && away.some((y) => y >= a && y <= z) ? 'unknown' : 'no';
    }));
    const { list, full } = history(); const v = [];
    list.forEach((m, i) => {
      if (m.k !== 'trade' || !m.f) return; const y = +m.d.slice(0, 4); if (refs && !clubFits(m.f, y, refs)) return;
      // He has to have played for them again: in a later season, or twice in the order of his clubs that year.
      const again = st.some((s) => s.t === m.f && s.y > y) || (p.order?.[y] ?? []).filter((t) => t === m.f).length > 1;
      const maybe = !again && +m.d.slice(4, 6) < 10 && clubsIn(y).includes(m.f) && list.slice(i + 1).some((n) => n.t === m.f && n.d.startsWith(String(y))); // sent back that summer
      v.push(again ? (m.open ? 'unknown' : 'yes') : maybe ? 'unknown' : 'no');
    });
    const r = any(v); return r === 'no' && !full ? 'unknown' : r;
  }

  // ---- starting, relieving and the designated hitter ----
  // Does this season line fit the question's years, team and league? null when the league is unknown.
  function scoped(r) { if (!keep(r)) return false; return q.league ? cat.inPlace(r.t, r.y, q.league, q.division) : true; }
  function roleGames(fit) {
    let SP = [0, 0]; let RP = [0, 0];
    for (const r of p.pitching) {
      const f = fit(r); if (f === false || r.G === 0) continue;
      const a = r.GS == null ? [0, r.G ?? Infinity] : [r.GS, r.GS]; const b = r.GS == null || r.G == null ? [0, r.G ?? Infinity] : [r.G - r.GS, r.G - r.GS];
      SP = add(SP, f === null ? [0, a[1]] : a); RP = add(RP, f === null ? [0, b[1]] : b);
    }
    const c = p.pitchingCareer; // only a career total is known, so a narrower question stays open
    const narrow = q.when || q.team || q.league;
    if (c && (!narrow || cat.stints(p).some((s) => scoped(s) !== false))) { const n = c.GS == null ? [[0, c.G], [0, c.G]] : [[c.GS, c.GS], [c.G - c.GS, c.G - c.GS]]; SP = add(SP, narrow ? [0, n[0][1]] : n[0]); RP = add(RP, narrow ? [0, n[1][1]] : n[1]); }
    return { SP, RP };
  }
  function pitchRole() {
    const g = roleGames(scoped); const mine = g[q.role]; const other = g[q.role === 'SP' ? 'RP' : 'SP'];
    if (mine[1] === 0) return 'no';
    if (q.mode === 'ever') return mine[0] > 0 ? 'yes' : 'unknown';
    // A role needs him to be a pitcher in the first place: over his career, or in the seasons asked about.
    if (!cat.isPitcher(p)) return 'no';
    if (q.mode === 'only') return mine[0] === 0 ? 'unknown' : other[0] > 0 ? 'no' : other[1] > 0 ? 'unknown' : 'yes';
    if (q.when || q.team || q.league) {
      const pitched = mine[1] + other[1]; const all = p.batting.filter((r) => scoped(r) !== false).reduce((s, r) => s + (r.G ?? 0), 0);
      if (pitched < ROLE_GAMES && pitched < REGULAR_SHARE * all) return 'no';
    } else if (q.mode === 'primary' && p.primary !== 'P') return p.primary ? 'no' : 'unknown';
    if (q.mode === 'primary') return moreThan(mine, other);
    if (mine[0] > other[1] || mine[0] >= ROLE_SHARE * (mine[0] + other[1])) return 'yes';
    return mine[1] < ROLE_SHARE * (mine[1] + other[0]) ? 'no' : 'unknown';
  }
  // Moved from one role to the other: at least two seasons mainly in the first, then at least two mainly in the second, with each
  // the more common role on its side of the change. A single season at the very start or end is too thin to call.
  function roleShift() {
    if (!p.pitching.length || !cat.isPitcher(p)) return p.pitchingCareer && cat.isPitcher(p) ? 'unknown' : 'no';
    const by = new Map();
    for (const r of p.pitching) { if (r.GS == null || r.G == null) return 'unknown'; const v = by.get(r.y) ?? [0, 0]; by.set(r.y, [v[0] + r.GS, v[1] + r.G - r.GS]); }
    const roles = [...by].sort((a, b) => a[0] - b[0]).filter(([, [a, b]]) => a + b >= ROLE_GAMES).map(([, [a, b]]) => (a > b ? 'SP' : b > a ? 'RP' : null)).filter(Boolean);
    const n = (l, k) => l.filter((v) => v === k).length; let thin = false;
    for (let i = 1; i < roles.length; i++) {
      const [a, b] = [roles.slice(0, i), roles.slice(i)]; const [x, y] = [n(a, q.from), n(b, q.to)];
      if (x <= n(a, q.to) || y <= n(b, q.from)) continue;
      if (x >= 2 && y >= 2) return 'yes';
      if ((x === 1 && i === 1 && y >= 2) || (y === 1 && i === roles.length - 1 && x >= 2)) thin = true;
    }
    return thin ? 'unknown' : 'no';
  }
  // Designated hitter within some seasons, a team or a league. The position began in the American League in 1973, so earlier
  // seasons are a certain No.
  function designated() {
    if (!p.dh) return cat.years(p).every((y) => y < 1973 || !inWhen(y, q.when)) ? 'no' : 'unknown';
    let g = [0, 0]; let gs = [0, 0];
    for (const r of p.dh) { const f = scoped(r); if (f === false) continue; const a = cell(r.G); const b = r.GS == null ? [0, a[1]] : cell(r.GS); g = add(g, f === null ? [0, a[1]] : a); gs = add(gs, f === null ? [0, b[1]] : b); }
    if (g[1] === 0) return 'no';
    if (q.mode === 'ever') return g[0] > 0 ? 'yes' : 'unknown';
    if (q.mode === 'start') return gs[0] > 0 ? 'yes' : gs[1] === 0 ? 'no' : 'unknown';
    let all = p.batting.filter((r) => scoped(r) !== false); if (all.some((r) => r.G == null)) all = null;
    const total = all ? all.reduce((s, r) => s + r.G, 0) : q.when || q.team || q.league ? null : Object.values(p.positions).reduce((a, b) => a + b, 0);
    if (total === null || g[0] !== g[1]) return 'unknown';
    if (q.mode === 'is') return yn(g[0] >= REGULAR_SHARE * total);
    return yn(g[0] > total / 2); // "full-time", and "primarily" for part of a career
  }

  function codes(a) { return a === 'ANY' ? ANY_AWARD : [a]; }
  function awardTotal(a, fit) { return codes(a).map((c) => awardCount(c, fit)).reduce(add, [0, 0]); }

  // How many times he won it, as [certain, possible]. With a team or league, "fit" tests that season's clubs:
  // true, false or null when unknown.
  function awardCount(a, fit) {
    if (a === 'WS' && wsBlank) return [0, Infinity];
    const ring = a === 'WS' && fit; // a title belongs to the club he played for that October, or to the champion he had been with
    let lo = 0; let hi = 0;
    for (const y of (p.awards[a] ?? []).filter((v) => inWhen(v, q.when))) {
      if (!fit) { lo += 1; hi += 1; continue; }
      if (ring && octoberClub(y)) { const f = fit({ t: octoberClub(y), y }); if (f) lo += 1; if (f !== false) hi += 1; continue; }
      const given = p.awardLeagues?.[a]?.[y]; // the league that gave the award, when the source says
      let st = cat.stints(p).filter((s) => s.y === y);
      if (given) { const own = st.filter((s) => cat.leagueOf(s.t, y) === given); if (own.length) st = own; }
      const fits = st.map(fit);
      if (fits.length && fits.every((f) => f === true)) { lo += 1; hi += 1; }
      else if (!fits.length || fits.some((f) => f !== false)) hi += 1; // more than one club that season: can't be pinned to one
    }
    // Years the source leaves open, such as a title won by a team he was traded away from.
    for (const y of (p.awardsMaybe?.[a] ?? []).filter((v) => inWhen(v, q.when))) {
      let st = cat.stints(p).filter((s) => s.y === y);
      if (ring) { const won = st.filter((s) => /[Wn]/.test(cat.teamYear(s.t, y) ?? '')); if (won.length) st = won; }
      if (!fit || !st.length || st.some((s) => fit(s) !== false)) hi += 1;
    }
    return [lo, hi];
  }

  // ---- where he played, weighted by regular-season games or by seasons ----
  function appearances() {
    const games = new Map(); // `${team}|${year}` -> batting and pitching games
    for (const r of p.batting.filter((x) => inWhen(x.y, q.when))) games.set(`${r.t}|${r.y}`, { b: r.G });
    for (const r of p.pitching.filter((x) => inWhen(x.y, q.when))) games.set(`${r.t}|${r.y}`, { ...games.get(`${r.t}|${r.y}`), p: r.G });
    return [...games].map(([k, v]) => { const [t, y] = k.split('|'); return { t, y: +y, g: v.b === null || v.p === null ? [v.b ?? v.p ?? 0, Infinity] : v.b !== undefined ? [Math.max(v.b, v.p ?? 0), Math.max(v.b, v.p ?? 0)] : [v.p, v.p + 5] }; });
  }
  function bucket(s, kind) { return kind === 'league' ? cat.leagueOf(s.t, s.y) : cat.divisionOf(s.t, s.y); }
  function anyIn(pl) { const v = cat.stints(p).map((s) => cat.inPlace(s.t, s.y, pl.league, pl.division)); return v.includes(true) ? true : v.includes(null) ? null : false; }
  function placeCount(kind) {
    const names = cat.stints(p).map((s) => bucket(s, kind)); const known = new Set(names.filter((b) => b));
    return [known.size, known.size + names.filter((b) => b === null).length];
  }
  // Intervals for the seasons or games that pass the test. A season split between clubs counts for each of them.
  function weigh(unit, test2) {
    const list = appearances().map((s) => ({ ...s, v: test2(s) })).filter((s) => s.v !== false);
    if (unit !== 'seasons') return list.map((s) => (s.v === null ? [0, s.g[1]] : s.g));
    return [...new Set(list.map((s) => s.y))].map((y) => (list.some((s) => s.y === y && s.v) ? [1, 1] : [0, 1]));
  }
  // More than any single rival. A tie is not "most".
  function mostOf(mine, rivalName, unit) {
    const all = appearances(); if (!all.length) return q.when ? 'no' : 'unknown';
    if (all.some((s) => mine(s) === null)) return 'unknown';
    const own = sum(weigh(unit, (s) => mine(s) === true));
    if (own[1] === 0) return 'no';
    const rivals = [...new Set(all.filter((s) => !mine(s)).map(rivalName))].map((n) => sum(weigh(unit, (s) => !mine(s) && rivalName(s) === n)));
    const v = rivals.map((r) => moreThan(own, r));
    return v.includes('no') ? 'no' : v.includes('unknown') ? 'unknown' : 'yes';
  }
  // Strictly more than half ("gt") or at least half ("gte") of his games.
  function share(mine) {
    const own = sum(weigh('games', mine)); const rest = sum(appearances().filter((s) => mine(s) !== true).map((s) => (mine(s) === null ? [0, s.g[1]] : s.g)));
    if (q.op === 'gte') return own[1] === 0 ? 'no' : own[0] >= rest[1] ? 'yes' : own[1] < rest[0] ? 'no' : 'unknown';
    return moreThan(own, rest);
  }
  function same(list) { return list.length && list.every((v) => v === list[0]) ? list[0] : 'unknown'; }
  function clubsIn(y) { return [...new Set(cat.stints(p).filter((s) => s.y === y).map((s) => s.t))]; }
  // The order he played for two clubs, from the season and, within one season, the order of his clubs that year.
  // "A before B" compares his first game for each, so someone who went back later still gets one answer. "A after B" is Yes if he
  // played for A at any time after his first game for B. Without both clubs it is No.
  function teamOrder() {
    const seq = cat.years(p).flatMap((y) => { const o = p.order?.[y]; const c = clubsIn(y); return (o ?? c).map((t, i) => ({ t, y, at: y * 100 + (o ? i : 0), open: !o && c.length > 1 })); });
    const other = cat.resolveTeam(q.other); const a = seq.filter(inTeam(refs)); const b = seq.filter(inTeam(other)); if (!a.length || !b.length) return 'no';
    const [x, z] = q.when2 === 'before' ? [a[0], b[0]] : [b[0], a.at(-1)]; return x.at < z.at ? 'yes' : x.at === z.at && x.open && x.t !== z.t ? 'unknown' : 'no';
  }
  // One club, unless he changed teams that season and the source doesn't give the order.
  function debutTeams() { return p.debutTeam ? [p.debutTeam] : clubsIn(cat.years(p)[0]); }
  function finalTeams() { return p.finalTeam ? [p.finalTeam] : clubsIn(cat.years(p).at(-1)); }
  function mostById(id) { return mostOf((s) => s.t === id, (s) => s.t, 'games'); }

  // Age at his first or last game, from exact dates when the source has them, else as a range.
  function age() {
    if (!p.born) return 'unknown';
    const [by, bm, bd] = p.born.split('-').map(Number); const first = q.at === 'debut';
    const y = first ? cat.years(p)[0] : cat.years(p).at(-1); const date = first ? p.debutDate : p.finalDate;
    if (date && +date.slice(0, 4) === y) { const [, m, d] = date.split('-').map(Number); return decide(cell(y - by - (m < bm || (m === bm && d < bd) ? 1 : 0)), q.op, q.n); }
    return decide([y - by - 1, y - by], q.op, q.n);
  }

  // Seasons he led his league. Seasons outside the source's span stay open.
  function ledCount() {
    const span = cat.ledSpan(q.stat); if (!span || !p.led) return [0, Infinity];
    if (PITCHING[q.stat] && !p.pitching.length && !p.pitchingCareer) return [0, 0];
    const fits = (y) => inWhen(y, q.when) && (!q.league || cat.stints(p).some((s) => s.y === y && cat.leagueOf(s.t, y) === q.league));
    const lo = (p.led[q.stat] ?? []).filter(fits).length;
    const open = new Set([...(p.ledMaybe?.[q.stat] ?? []), ...cat.years(p).filter((y) => y < span[0] || y > span[1])].filter((y) => fits(y) && !p.led[q.stat]?.includes(y)));
    return [lo, lo + open.size];
  }

  // Every condition must hold in one and the same season.
  function sameSeason() {
    const parts = q.all.map((c) => (c.stat ? { c, by: isRate(c.stat) ? null : seasons(c.stat) } : { c }));
    const keys = new Set([...cat.years(p).filter((y) => inWhen(y, q.when)), ...parts.flatMap((x) => (x.by ? [...x.by.keys()] : []))]);
    const won = (a, y) => (p.awards[a]?.includes(y) ? 'yes' : p.awardsMaybe?.[a]?.includes(y) || typeof y !== 'number' ? 'unknown' : 'no');
    return any([...keys].map((y) => {
      const v = parts.map(({ c, by }) => (c.award ? won(c.award, y) : by ? decide(by.get(y) ?? (typeof y === 'number' ? [0, 0] : [0, Infinity]), c.op, c.n) : rateIn(c, y)));
      for (const a of q.lacks ?? []) { const w = won(a, y); v.push(w === 'yes' ? 'no' : w === 'no' ? 'yes' : 'unknown'); }
      return v.includes('no') ? 'no' : v.includes('unknown') ? 'unknown' : 'yes';
    }));
  }

  // Regular-season games by franchise. The named team must beat every other franchise. If the question names one city of a
  // franchise that moved ("Brooklyn Dodgers"), its years elsewhere count as a rival too.
  function mostGames() {
    const list = appearances();
    if (!list.length) return q.when ? 'no' : 'unknown';
    return any([...new Set(refs.map((x) => x.id))].map((id) => {
      const mine = inTeam(refs.filter((x) => x.id === id)); let own = [0, 0]; const rivals = new Map();
      for (const s of list) if (mine(s)) own = add(own, s.g); else rivals.set(s.t, add(rivals.get(s.t) ?? [0, 0], s.g));
      const r = [...rivals.values()];
      if (own[1] === 0 || r.some((v) => v[0] >= own[1])) return 'no';
      return r.every((v) => v[1] < own[0]) ? 'yes' : 'unknown';
    }));
  }

  function seasonAny(o) { return any([...seasons(o.stat).values()].map((v) => decide(v, o.op, o.n))) }

  function isRate(stat) { return stat === 'AVG' || stat === 'ERA'; }
  function rateIn({ stat, op, n }, y, a = seasons(stat === 'AVG' ? 'H' : 'ER'), b = seasons(stat === 'AVG' ? 'AB' : 'OUTS')) {
    if (!b.has(y)) return 'no';
    const min = stat === 'AVG' ? minAtBats(y) : minOuts(y);
    if (b.get(y)[1] < (y === 'unknown season' ? 120 : min)) return 'no';
    if (a.get(y)[0] !== a.get(y)[1] || b.get(y)[0] !== b.get(y)[1]) return 'unknown';
    return yn(test[op](rateValue(stat, a.get(y)[0], b.get(y)[0]), n));
  }
  function rateValue(stat, a, b) { return stat === 'AVG' ? Math.round((a / b) * 1000) / 1000 : Math.round(((a * 27) / b) * 100) / 100; }
  function rate({ stat, op, n, scope }) {
    const [num, den] = stat === 'AVG' ? ['H', 'AB'] : ['ER', 'OUTS'];
    if (scope === 'career') {
      const a = careerTotal(num); const b = careerTotal(den);
      if (stat === 'ERA' && b[1] === 0) return 'no'; // never pitched, so there is no ERA to meet the mark
      if (a[0] !== a[1] || b[0] !== b[1] || b[0] === 0) return 'unknown';
      return yn(test[op](rateValue(stat, a[0], b[0]), n));
    }
    const a = seasons(num); const b = seasons(den);
    return any([...b.keys()].map((y) => rateIn({ stat, op, n }, y, a, b)));
  }
}

// Position key 'OF' holds outfield games the source does not split into left, center and right.
const GROUPS = { OF: ['LF', 'CF', 'RF', 'OF'], IF: ['1B', '2B', '3B', 'SS'], MIF: ['2B', 'SS'], CIF: ['1B', '3B'], COF: ['LF', 'RF'], LSI: ['3B', 'SS'], RSI: ['1B', '2B'], UTM: ['C', '2B', 'SS', 'CF'] };
// "Is he a shortstop?" is yes if it is his main position or at least 20% of his games.
export const REGULAR_SHARE = 0.2;

function position(q, p, cat) {
  if (q.pos === 'P' && q.mode === 'is') return yn(cat.isPitcher(p));
  const set = GROUPS[q.pos] ?? [q.pos];
  if (q.team || q.when) { // games at each position in those seasons, with that club
    const refs = q.team ? cat.resolveTeam(q.team) : null; const fits = (r) => inWhen(r.y, q.when) && (!refs || refs.some((x) => x.id === r.t && r.y >= x.from && r.y <= x.to));
    const played = cat.stints(p).filter((s) => fits(s) && s.y <= cat.meta.seasons[1]); if (!played.length) return 'no';
    const rows = (p.posBy ?? []).filter(fits); const covered = played.every((s) => rows.some((r) => r.y === s.y && r.t === s.t));
    const at = {}; let gap = !covered; for (const r of rows) for (const [k, g] of Object.entries(r)) { if (k === 'y' || k === 't') continue; if (g === null) { if (set.includes(k)) gap = true; } else at[k] = (at[k] ?? 0) + g; }
    if (at.OF && set.some((k) => ['LF', 'CF', 'RF'].includes(k)) && !set.includes('OF')) gap = true;
    const mine = set.reduce((s, k) => s + (at[k] ?? 0), 0); const all = Object.values(at).reduce((a, b) => a + b, 0);
    if (q.mode === 'ever') return mine > 0 ? 'yes' : gap ? 'unknown' : 'no';
    if (gap || !all) return 'unknown';
    const top = Math.max(...Object.values(at)); const best = Object.keys(at).filter((k) => at[k] === top);
    if (q.mode === 'primary') return best.every((k) => set.includes(k)) ? 'yes' : best.some((k) => set.includes(k)) ? 'unknown' : 'no';
    return yn(best.some((k) => set.includes(k)) || mine / all >= REGULAR_SHARE);
  }
  const games = set.reduce((s, k) => s + (p.positions[k] ?? 0), 0);
  const first = cat.mainPosition(p);
  const main = set.includes(first) || (q.pos === 'OF' && first === 'OF');
  if (q.mode === 'primary') return first ? yn(main) : 'unknown';
  if (main) return 'yes';
  // Some 1800s players have no split of their outfield games in the source.
  const gap = !p.positionsComplete && set.some((k) => GROUPS.OF.includes(k));
  if (q.mode === 'ever') return games > 0 ? 'yes' : gap ? 'unknown' : 'no';
  const listed = Object.values(p.positions).reduce((a, b) => a + b, 0);
  const all = Math.max(listed, p.batting.reduce((s, r) => s + (r.G ?? 0), 0));
  if (all && games / all >= REGULAR_SHARE) return 'yes';
  return gap ? 'unknown' : 'no';
}
