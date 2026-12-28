// Merges players built from Lahman into the app's verified players. No file access here, so tests can run it directly.
//
// Rules: an existing player keeps his id and every fact he already has. Lahman only fills gaps. Differences are reported, never
// silently resolved. A Lahman player who might be an existing one, but can't be tied to exactly one, is held back.
import { parseName } from '../core/text.js';
import { countryOf } from '../core/places.js';

const BAT = ['G', 'AB', 'R', 'H', '2B', '3B', 'HR', 'RBI', 'SB', 'BB']; const PIT = ['G', 'GS', 'W', 'L', 'SV', 'SO', 'OUTS', 'ER', 'SHO', 'CG'];
const years = (p) => [...new Set([...p.batting, ...p.pitching].map((r) => r.y))].sort((a, b) => a - b);
const names = (p) => { const a = parseName(p.name); const b = parseName(p.legalName ?? p.name); const w = b.base.split(' '); return { list: new Set([a.compact, b.compact, w[0] + w.at(-1)]), last: a.base.split(' ').at(-1), suffix: a.suffix ?? b.suffix }; };
const clubs = (p) => new Set([...p.batting, ...p.pitching].map((r) => `${r.y}|${r.t}`));
const lahmanId = (p) => p.id.replace(/^lah-/, '');

// How two records are tied together, strongest evidence first. null means they aren't the same person as far as the data shows.
export function matchReason(a, b) {
  if (a.mlbId && b.mlbId) return a.mlbId === b.mlbId ? 'MLB id' : null;
  const x = names(a); const y = names(b); const named = [...x.list].some((n) => y.list.has(n));
  const born = a.born && b.born ? a.born === b.born : null; const debut = a.debutDate && b.debutDate ? a.debutDate === b.debutDate : null;
  if (x.suffix && y.suffix && x.suffix !== y.suffix) return null;
  if (named && born) return 'name and birth date';
  if (named && debut && born !== false) return 'name and debut date';
  // Sources can disagree on a birth date (Deacon White, Moonlight Graham). One debut and one club-season in common settle it.
  if (named && debut) { const c = clubs(b); if ([...clubs(a)].some((k) => c.has(k))) return 'name, debut date and club (birth dates differ)'; }
  if (x.last === y.last && born && (debut || years(a)[0] === years(b)[0])) return 'last name, birth date and debut'; // "Old Hoss" and "Charley" Radbourn
  if (named && born === null && years(a)[0] === years(b)[0] && years(a).at(-1) === years(b).at(-1)) return 'name, first and last season';
  return null;
}

export function mergePlayers({ base, lahman, previous = null, idMap = {} }) {
  const report = { counts: {}, matched: [], conflicts: [], heldBack: [], possibleDuplicates: [], impossible: [], filled: [] };
  // One impossible total in the source becomes unknown for that season. It doesn't stop the import.
  for (const p of lahman.players) for (const r of [...p.batting, ...p.pitching]) {
    const drop = (s, why) => { report.impossible.push({ lahmanId: lahmanId(p), name: p.name, season: r.y, stat: s, value: r[s], why }); r[s] = null; };
    for (const [s, v] of Object.entries(r)) if (typeof v === 'number' && v < 0) drop(s, 'below zero');
    if (r.GS != null && r.G != null && r.GS > r.G) drop('GS', `more than ${r.G} games`); if (r.H != null && r.AB != null && r.H > r.AB) drop('H', `more than ${r.AB} at-bats`);
  }
  const map = {}; const byApp = new Map(base.players.map((p) => [p.id, p])); const taken = new Map(); const merged = new Map(); const added = [];
  const byLast = new Map(); for (const p of base.players) { const l = names(p).last; byLast.set(l, [...(byLast.get(l) ?? []), p]); }
  for (const l of lahman.players) {
    const lid = lahmanId(l); const known = idMap[lid];
    let hits = known && byApp.has(known.id) ? [[byApp.get(known.id), known.how]] : (byLast.get(names(l).last) ?? []).concat(l.mlbId ? base.players.filter((p) => p.mlbId === l.mlbId) : []).filter((p, i, a) => a.indexOf(p) === i).map((p) => [p, matchReason(p, l)]).filter(([, why]) => why);
    if (hits.some(([, why]) => why === 'MLB id')) hits = hits.filter(([, why]) => why === 'MLB id');
    if (hits.length > 1 || (hits.length === 1 && taken.has(hits[0][0].id))) { report.heldBack.push({ lahmanId: lid, name: l.name, reason: hits.length > 1 ? `fits ${hits.map(([p]) => p.id).join(' and ')}` : `${hits[0][0].id} is already matched to ${taken.get(hits[0][0].id)}` }); continue; }
    if (hits.length) { const [p, how] = hits[0]; taken.set(p.id, lid); map[lid] = { id: p.id, how }; report.matched.push({ lahmanId: lid, id: p.id, name: p.name, how }); merged.set(p.id, combine(p, l, lahman.meta, report)); }
    else { map[lid] = { id: l.id, how: 'added from Lahman' }; added.push({ ...l, source: 'lahman' }); }
  }
  // Two Lahman records with one name and birth date are probably one man entered twice.
  const seen = new Map(); for (const p of lahman.players) if (p.born) { const k = `${parseName(p.name).compact}|${p.born}`; if (seen.has(k)) report.possibleDuplicates.push({ name: p.name, born: p.born, lahmanIds: [seen.get(k), lahmanId(p)] }); else seen.set(k, lahmanId(p)); }

  const out = base.players.map((p) => merged.get(p.id) ?? { ...p, source: 'mlb' }); const have = new Set([...out, ...added].map((p) => p.id));
  // Anyone from an earlier import who is missing from this release stays, so saved games keep working.
  const now = new Set(lahman.players.filter((p) => p.born).map((p) => `${parseName(p.name).compact}|${p.born}`)); // the same man under a newer id
  const earlier = (previous?.players ?? []).filter((p) => !have.has(p.id) && !map[lahmanId(p)] && !(p.born && now.has(`${parseName(p.name).compact}|${p.born}`)));
  out.push(...added, ...earlier);
  // The sample carried the names of same-name players. Drop each one that is now a real record.
  const real = new Set(out.map((p) => `${parseName(p.name).compact}|${years(p)[0]}`));
  for (const p of out) if (p.namesakes?.length) p.namesakes = p.namesakes.filter((n) => !real.has(`${parseName(n.name).compact}|${n.debut}`));
  report.counts = { existing: base.players.length, lahmanPlayers: lahman.players.length, matched: report.matched.length, added: added.length, heldBack: report.heldBack.length, keptWithoutLahman: base.players.length - merged.size, keptFromEarlierImport: earlier.length, total: out.length };
  const teams = [...lahman.teams]; for (const t of previous?.teams ?? []) if (!teams.some((x) => x.id === t.id)) teams.push(t);
  return {
    dataset: { meta: { ...lahman.meta, id: 'master', label: 'Merged player database', players: out.length, source: `${base.meta.source}; ${lahman.meta.source}`, sources: { mlb: base.meta.source, lahman: lahman.meta.source }, notice: `${lahman.meta.notice} ${base.meta.notice}` }, teams, teamYears: lahman.teamYears ?? {}, players: out },
    idMap: map, report,
  };
}

function combine(p, l, meta, report) {
  const note = (field, ours, theirs) => report.conflicts.push({ id: p.id, name: p.name, field, kept: ours, lahman: theirs });
  const m = { ...structuredClone(p), source: 'mlb+lahman', lahmanId: lahmanId(l) };
  // Whether he is active, and for whom, is kept in `later` but not used: Lahman can't say it for anyone else, so an answer would
  // give him away. His newer seasons stay, because a true Yes should never turn into a No.
  if (p.active !== false) { m.later = { active: p.active, currentTeam: p.currentTeam }; m.active = null; delete m.currentTeam; }
  for (const f of ['legalName', 'born', 'debutDate', 'finalDate', 'bats', 'throws', 'country', 'birthState']) {
    const [a, b] = f === 'country' ? [countryOf(p[f]), countryOf(l[f])] : [p[f], l[f]];
    if (a == null) { if (b != null) m[f] = b; } else if (b != null && a !== b && f !== 'legalName' && f !== 'birthState') note(f, a, b);
  }
  const seasons = (kind, stats) => {
    const theirs = new Map(l[kind].map((r) => [`${r.y}|${r.t}`, r]));
    for (const r of m[kind]) {
      const o = theirs.get(`${r.y}|${r.t}`); theirs.delete(`${r.y}|${r.t}`);
      if (!o) { if (r.y >= meta.seasons[0] && r.y <= meta.seasons[1]) note(`${kind} ${r.y}`, r.t, 'no such season'); continue; }
      for (const s of stats) if (r[s] == null) { if (o[s] != null) r[s] = o[s]; } else if (o[s] != null && o[s] !== r[s]) note(`${kind} ${r.y} ${s}`, r[s], o[s]);
    }
    return [...theirs.values()];
  };
  // A pitcher's season with no batting line is a gap to fill. Any other extra season is a difference.
  for (const r of seasons('batting', BAT)) if (p.pitching.some((x) => x.y === r.y && x.t === r.t)) { m.batting.push(r); report.filled.push({ id: p.id, name: p.name, field: `batting ${r.y}` }); } else note(`batting ${r.y}`, 'no such season', r.t);
  m.batting.sort((a, b) => a.y - b.y);
  if (p.pitchingCareer && l.pitching.length) { // only career pitching totals were known: take the seasons if they add up
    const bad = PIT.filter((s) => p.pitchingCareer[s] != null && l.pitching.reduce((a, r) => a + (r[s] ?? 0), 0) !== p.pitchingCareer[s]);
    if (bad.length) note('career pitching', bad.map((s) => `${s} ${p.pitchingCareer[s]}`).join(', '), bad.map((s) => `${s} ${l.pitching.reduce((a, r) => a + (r[s] ?? 0), 0)}`).join(', ')); else { m.pitching = l.pitching; m.pitchingCareer = null; }
  } else for (const r of seasons('pitching', PIT)) note(`pitching ${r.y}`, 'no such season', r.t);
  if (!p.positionsComplete && l.positionsComplete) { for (const k of ['LF', 'CF', 'RF', 'OF']) if (l.positions[k]) m.positions[k] = l.positions[k]; m.positionsComplete = true; }
  for (const a of ['MVP', 'CY', 'ROY', 'GG', 'SS', 'AS', 'HOF']) {
    const x = new Set((p.awards[a] ?? []).filter((y) => y <= meta.seasons[1] || a === 'HOF')); const y = new Set(l.awards[a] ?? []); const open = new Set(l.awardsMaybe?.[a] ?? []);
    const diff = [...x].filter((v) => !y.has(v) && !open.has(v)).map((v) => `+${v}`).concat([...y].filter((v) => !x.has(v)).map((v) => `-${v}`)); if (diff.length) note(`award ${a}`, [...x].join(', '), [...y].join(', '));
  }
  if (l.awardLeagues) m.awardLeagues ??= l.awardLeagues;
  m.bbref = l.bbref ?? null;
  delete m.difficulty; // levels are worked out inside each category, not stored on the player (core/levels.js)
  // League leaders and rare feats are worked out the same way for everyone, so an answer never shows which source he came from.
  for (const s of Object.keys(p.led ?? {})) if (meta.led[s]) { const a = p.led[s].filter((y) => y <= meta.seasons[1]).join(); const b = (l.led[s] ?? []).join(); if (a !== b) note(`led league ${s}`, a, b); }
  if (l.posBy) m.posBy = l.posBy; if (l.postTeam) m.postTeam = l.postTeam; if (l.order) m.order = l.order;
  if (l.mlbId && p.mlbId && l.mlbId !== p.mlbId) note('MLB id', p.mlbId, l.mlbId);
  Object.assign(m, { led: l.led, ledMaybe: l.ledMaybe, feats: l.feats, featsMaybe: {}, debutTeam: l.debutTeam, finalTeam: l.finalTeam });
  return m;
}

// Everything that has to be true before a merged database is saved. Returns the problems found.
export function validateDataset(d, teams, { table = null, base = null } = {}) {
  const bad = []; const ids = new Set(); const mlb = new Set(); const known = new Set([...teams, ...d.teams].map((t) => t.id));
  for (const p of d.players) {
    if (ids.has(p.id)) bad.push(`Duplicate id ${p.id}`); ids.add(p.id);
    if (p.mlbId) { if (mlb.has(p.mlbId)) bad.push(`${p.name}: MLB id ${p.mlbId} is used twice`); mlb.add(p.mlbId); }
    if (!p.name?.trim()) bad.push(`${p.id} has no name`); if (!years(p).length) bad.push(`${p.id} has no seasons`);
    for (const kind of ['batting', 'pitching']) {
      const rows = new Set();
      for (const r of p[kind]) {
        const k = `${r.y}|${r.t}`; if (rows.has(k)) bad.push(`${p.id}: two ${kind} rows for ${k}`); rows.add(k); if (!known.has(r.t)) bad.push(`${p.id}: unknown team ${r.t} in ${r.y}`);
        for (const [s, v] of Object.entries(r)) if (typeof v === 'number' && v < 0) bad.push(`${p.id} ${r.y}: ${s} is ${v}`);
        if (r.GS != null && r.G != null && r.GS > r.G) bad.push(`${p.id} ${r.y}: ${r.GS} starts in ${r.G} games`); if (r.H != null && r.AB != null && r.H > r.AB) bad.push(`${p.id} ${r.y}: ${r.H} hits in ${r.AB} at-bats`);
      }
    }
  }
  for (const p of base?.players ?? []) if (!ids.has(p.id)) bad.push(`Existing player ${p.id} (${p.name}) is missing`);
  if (d.meta.players !== d.players.length) bad.push(`The file says ${d.meta.players} players but holds ${d.players.length}`);
  if (table) { // A few loose ids are reported with the source tables. Many mean the files don't belong together.
    const people = new Set(table('People').map((r) => r.playerID)); for (const n of ['Batting', 'Pitching', 'Appearances']) { const lost = new Set(table(n).filter((r) => !people.has(r.playerID)).map((r) => r.playerID)); if (lost.size > new Set(table(n).map((r) => r.playerID)).size / 100) bad.push(`${n}: ${lost.size} player ids are not in People (${[...lost].slice(0, 5).join(', ')})`); } }
  return bad;
}
