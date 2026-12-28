// Read-only view over one dataset: players, teams, pools and the name directory.
import { parseName } from './text.js';
import { createLevels } from './levels.js';

export const LEVELS = ['easy', 'medium', 'hard', 'expert'];
export const CATEGORIES = ['all', 'hitters', 'pitchers', 'era', 'team', 'teamera'];
export const TEAM_ERAS = [1960, 1970, 1980, 1990, 2000, 2010, 2020]; // the decades offered with a team
const OF = ['LF', 'CF', 'RF'];
// A pitcher has pitched in at least PITCHER_GAMES games (or pitcher is his main position).
// A hitter has HITTER_GAMES or more games at another position, or is not a pitcher at all.
// A two-way player meets both tests and is in both pools.
export const PITCHER_GAMES = 20;
export const HITTER_GAMES = 50;

export function createCatalog({ dataset, teams, difficulty, recognition = {}, knownNames = [], moves = null, status = null }) {
  const allTeams = [...teams, ...(dataset.teams ?? [])];
  const teamById = new Map(allTeams.map((t) => [t.id, t]));
  const players = dataset.players;
  const byId = new Map(players.map((p) => [p.id, p]));
  // Who is active, and with which club, comes from its own file so it can be refreshed without touching the players. A player newer
  // than that file stays unknown.
  if (status && !dataset.meta.isSample) for (const p of players) {
    const c = status.players[p.id]; const last = Math.max(...[...p.batting, ...p.pitching].map((r) => r.y));
    if (c === undefined && last < status.season - 1) { p.active = false; p.currentTeam = null; } else if (c === undefined || c === '?' || last > status.season) { p.active = null; delete p.currentTeam; }
    else if (c === 'r') { p.active = false; p.currentTeam = null; } else { p.active = true; if (c === '+') delete p.currentTeam; else p.currentTeam = c; }
  }

  const rows = (p) => [...p.batting, ...p.pitching];
  const years = (p) => (p._years ??= [...new Set(rows(p).map((r) => r.y))].sort((a, b) => a - b));
  const stints = (p) => (p._stints ??= [...new Set(rows(p).map((r) => `${r.t}|${r.y}`))].map((s) => { const [t, y] = s.split('|'); return { t, y: Number(y) }; }));
  const nonPitch = (p) => Object.entries(p.positions).reduce((s, [k, g]) => s + (k === 'P' ? 0 : g), 0);
  const isPitcher = (p) => p.primary === 'P' || (p.positions.P ?? 0) >= PITCHER_GAMES;
  const isHitter = (p) => !isPitcher(p) || nonPitch(p) >= HITTER_GAMES;
  // MLB lists a player's current position as his primary one, so an outfielder who ends up at DH is listed as a DH.
  // For DH and two-way listings, use the position he played most.
  const mainPosition = (p) => (['DH', 'TWP'].includes(p.primary) ? Object.entries(p.positions).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null : p.primary);
  // Who belongs to a category. Only his games decide this, never his fame or how much is known about him.
  function members({ category = 'all', decade, team }) {
    return players.filter((p) => {
      if (category === 'hitters') return isHitter(p);
      if (category === 'pitchers') return isPitcher(p);
      if (category === 'era') return years(p).some((y) => y >= decade && y <= decade + 9);
      if (category === 'team') return stints(p).some((s) => s.t === team);
      if (category === 'teamera') return stints(p).some((s) => s.t === team && s.y >= decade && s.y <= decade + 9); // his seasons with that club, not his career
      return true;
    });
  }
  // Everyone's level inside one category (see levels.js). A level set by hand in data/difficulty.json comes first: "id" for the categories
  // without a team, "id@mlb-147" for that team, "id@mlb-147|2020" for that team and decade. The small starter set has its own fixed levels.
  const rated = createLevels({ players, years, recognition, now: dataset.meta.seasons[1] }); const levels = new Map();
  function levelsOf({ category = 'all', decade, team } = {}) {
    const era = category === 'era' || category === 'teamera'; const club = category === 'team' || category === 'teamera'; const key = `${category}|${club ? team : ''}|${era ? decade : ''}`;
    if (levels.has(key)) return levels.get(key);
    const list = members({ category, decade, team }); const at = club ? `@${team}${era ? `|${decade}` : ''}` : ''; const hand = (p) => { const d = difficulty[`${p.id}${at}`] ?? difficulty[`mlb-${p.mlbId}${at}`]; return LEVELS.includes(d) ? d : null; };
    let m;
    if (dataset.meta.isSample) m = new Map(list.map((p) => [p, hand(p) ?? difficulty[p.id] ?? p.difficulty ?? null]));
    else if (!era && !club) m = rated.assign(list, rated.fame, hand);
    else {
      const inside = (s) => (!club || s.t === team) && (!era || (s.y >= decade && s.y <= decade + 9));
      const run = new Set(list.flatMap((p) => rated.seasonsOf(p).filter(inside).map((s) => s.y))).size; // how many seasons the category covers
      const [most, pull] = category === 'team' ? [7, 0.55] : category === 'teamera' ? [4.5, 0.6] : [5, 0.65];
      m = rated.assign(list, (p) => rated.score(p, inside, Math.max(1, Math.min(most, run * 0.5)), pull), hand);
    }
    levels.set(key, m); return m;
  }
  const level = (p, settings) => levelsOf(settings).get(p) ?? null;
  function pool({ difficulty: d, ...settings }) { const list = members(settings); if (!d) return list; const m = levelsOf(settings); return list.filter((p) => m.get(p) === d); }

  // The clubs offered under By Team. A franchise keeps one id through every move and change of name.
  const franchises = teams.map((t) => { const e = t.eras.at(-1); return { id: t.id, label: t.label ?? e.nicks[0], current: e.to >= 9999 }; }).sort((a, b) => a.label.localeCompare(b.label));
  // Which choices have at least one player. Only yes or no ever leaves here, never how many.
  function open() {
    const out = Object.fromEntries(LEVELS.map((d) => [d, {}]));
    // With 40 or more players every level has some, so only small categories need their levels worked out here.
    const size = new Map(); const more = (k) => size.set(k, (size.get(k) ?? 0) + 1);
    for (const p of players) { more('all'); if (isHitter(p)) more('hitters'); if (isPitcher(p)) more('pitchers'); for (const k of new Set([...years(p).map((y) => Math.floor(y / 10) * 10), ...stints(p).flatMap((s) => [s.t, `${s.t}|${Math.floor(s.y / 10) * 10}`])])) more(k); }
    const mark = (k, s) => { const n = size.get(k) ?? 0; if (n) for (const d of n >= 40 && !dataset.meta.isSample ? LEVELS : new Set(levelsOf(s).values())) if (out[d]) out[d][k] = true; };
    for (const category of ['all', 'hitters', 'pitchers']) mark(category, { category });
    for (const decade of decades) mark(decade, { category: 'era', decade });
    for (const t of franchises) { mark(t.id, { category: 'team', team: t.id }); if (t.current) for (const decade of TEAM_ERAS) mark(`${t.id}|${decade}`, { category: 'teamera', team: t.id, decade }); }
    return out;
  }
  const decades = [...new Set(players.flatMap((p) => years(p).map((y) => Math.floor(y / 10) * 10)))].sort((a, b) => a - b);

  // ---- team names ----
  const mentions = []; // { text, kind: 'full' | 'nick' | 'city', id, from, to }
  // "Red Sox" alone means Boston. A club added by an import that shares a nickname on the main list, such as the Memphis Red Sox,
  // needs its full name.
  const listed = new Set(teams.flatMap((t) => t.eras.flatMap((e) => e.nicks))); const main = new Set(teams.map((t) => t.id));
  for (const t of allTeams) for (const e of t.eras) {
    for (const n of e.nicks) {
      const alone = main.has(t.id) || !listed.has(n);
      if (alone) mentions.push({ text: n, kind: 'nick', id: t.id, from: e.from, to: e.to });
      // "an American" and "a National" are a nationality or a league, not the old Boston Americans or a National.
      if (alone && n.endsWith('s') && !['americans', 'nationals'].includes(n)) mentions.push({ text: n.slice(0, -1), kind: 'singular', id: t.id, from: e.from, to: e.to });
      for (const c of [...e.cities, ...(e.withNick ?? [])]) mentions.push({ text: `${c} ${n}`, kind: 'full', id: t.id, from: e.from, to: e.to });
      for (const c of [...e.cities, ...(e.withNick ?? [])]) if (n.endsWith('s')) mentions.push({ text: `${c} ${n.slice(0, -1)}`, kind: 'full', id: t.id, from: e.from, to: e.to });
    }
    for (const c of e.cities) mentions.push({ text: c, kind: 'city', id: t.id, from: e.from, to: e.to });
  }
  const phrases = new Map();
  for (const m of mentions) { const k = `${m.kind}:${m.text}`; if (!phrases.has(k)) phrases.set(k, []); phrases.get(k).push(m); }

  // Longest full name first, then nickname, then city.
  const ordered = ['full', 'nick', 'singular', 'city'].flatMap((kind) =>
    [...phrases.keys()].filter((k) => k.startsWith(kind + ':')).map((k) => ({ kind, text: k.slice(kind.length + 1) })).sort((a, b) => b.text.length - a.text.length));
  function findTeam(text) {
    for (const { kind, text: t } of ordered) {
      // "a Yankee" is a team mention; a bare singular word is not.
      const re = kind === 'singular' ? new RegExp(`\\b(?:a|an|former|ex) ${t}\\b`) : new RegExp(`\\b${t}\\b`);
      const m = re.exec(text);
      if (m) return { kind, key: t, span: m[0], index: m.index };
    }
    return null;
  }
  // The longest club name at the start of the text, for reading lists of clubs.
  function teamAt(text) {
    const words = text.split(' ');
    for (let n = Math.min(6, words.length); n >= 1; n--) { const t = words.slice(0, n).join(' '); for (const kind of ['full', 'nick', 'city']) if (phrases.has(`${kind}:${t}`)) return { kind, key: t, text: t }; }
    return null;
  }
  function resolveTeam(key) {
    for (const kind of ['full', 'nick', 'singular', 'city']) {
      const hit = phrases.get(`${kind}:${String(key).toLowerCase()}`);
      if (hit) return hit.map(({ id, from, to }) => ({ id, from, to }));
    }
    return null;
  }
  // One spelling per team, so "a Yankee", "New York Yankees" and "Yankees" become the same query.
  const refKey = (key) => JSON.stringify([...new Set((resolveTeam(key) ?? []).map((r) => `${r.id}|${r.from}|${r.to}`))].sort());
  const nickByRefs = new Map();
  for (const { kind, text: t } of ordered) if (kind === 'nick') { const k = refKey(t); const old = nickByRefs.get(k); if (!old) nickByRefs.set(k, t); }
  // The first nickname listed for a team is its usual one.
  for (const t of [...allTeams].reverse()) for (const e of t.eras) if (phrases.has(`nick:${e.nicks[0]}`)) nickByRefs.set(refKey(e.nicks[0]), e.nicks[0]);
  const canonicalTeam = (key) => nickByRefs.get(refKey(key)) ?? String(key).toLowerCase();
  const teamWords = new Set([...phrases.keys()].flatMap((k) => k.slice(k.indexOf(':') + 1).split(' ')));

  const leagueOf = (id, y) => teamById.get(id)?.league?.find(([, a, b]) => y >= a && y <= b)?.[0] ?? null;

  // A division counts only for the seasons the team was in it. Before 1969 there were none: ''. null means unknown.
  const divisionOf = (id, y) => (y < 1969 ? '' : teamById.get(id)?.divisions?.find(([, a, b]) => y >= a && y <= b)?.[0] ?? null);
  // Was this team in this league (and division) that season? true, false or null when unknown.
  function inPlace(id, y, league, division) {
    if (division) { const d = divisionOf(id, y); return d === null ? null : d === `${league} ${division}`; }
    const l = leagueOf(id, y); return l === null ? null : l === league;
  }

  // ---- people ----
  const directory = []; // { name, debut, id|null, forms:[{compact,suffix}] }
  for (const p of players) {
    const legal = parseName(p.legalName);
    const w = legal.base.split(' ');
    directory.push({ name: p.name, debut: years(p)[0], id: p.id, listed: parseName(p.name), forms: [parseName(p.name), legal, { base: `${w[0]} ${w.at(-1)}`, compact: w[0] + w.at(-1), suffix: legal.suffix }] });
    for (const n of p.namesakes ?? []) directory.push({ name: n.name, debut: n.debut, id: null, listed: parseName(n.name), forms: [parseName(n.name)] });
  }
  // Names of other real major leaguers, so a guess outside the small sample is still recognised. Full imports don't need them.
  if (dataset.meta.isSample) {
    const have = new Set(directory.flatMap((d) => d.forms.map((f) => f.compact)));
    for (const n of knownNames) { const l = parseName(n); if (!have.has(l.compact) || (l.suffix && !directory.some((d) => d.forms.some((f) => f.compact === l.compact && f.suffix === l.suffix)) && !players.some((p) => parseName(p.name).compact === l.compact))) directory.push({ name: n, debut: null, id: null, listed: l, forms: [l] }); }
  }
  const byCompact = new Map();
  for (const d of directory) for (const f of d.forms) {
    if (!byCompact.has(f.compact)) byCompact.set(f.compact, []);
    if (!byCompact.get(f.compact).includes(d)) byCompact.get(f.compact).push(d);
  }

  return {
    meta: dataset.meta, players, byId, years, stints, rows, isPitcher, isHitter, mainPosition, nonPitch, level, pool, decades,
    directory, teamAt, franchises, open, findTeam, resolveTeam, canonicalTeam, teamWords, leagueOf, divisionOf, inPlace, byCompact, OF,
    hasPositionsBySeason: !!dataset.meta.positionsBySeason, hasTeamYears: !!dataset.meta.teamYears,
    // Letters for how a club's season ended (see import-lahman.mjs). null outside the seasons covered.
    teamYear: (id, y) => (dataset.meta.teamYears && y >= dataset.meta.teamYears[0] && y <= dataset.meta.teamYears[1] ? dataset.teamYears?.[id]?.[y] ?? '' : null),
    hasMoves: !!moves, movesOf: (p) => moves?.players[p.id], movesTo: moves?.meta.seasons[1], movesNotice: moves?.meta.notice, statusInfo: status && !dataset.meta.isSample ? { asOf: status.asOf, source: status.source } : null,
    hasStat: (s) => dataset.meta.stats.includes(s),
    hasLed: (s) => !!dataset.meta.led?.[s], ledSpan: (s) => dataset.meta.led?.[s], hasFeat: (f) => !!dataset.meta.feats?.includes(f),
  };
}
