// Matches a typed guess to one real person, or suggests corrections for a misspelling.
// It works from the whole name directory and never knows who the mystery player is.
import { parseName } from './text.js';

// Edit distance that counts a swap of two neighbouring letters as one mistake. Stops early above max.
export function distance(a, b, max = 3) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let p2 = null; let p1 = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i]; let low = i;
    for (let j = 1; j <= b.length; j++) {
      let v = Math.min(p1[j] + 1, row[j - 1] + 1, p1[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, p2[j - 2] + 1);
      row.push(v); low = Math.min(low, v);
    }
    if (low > max) return max + 1;
    p2 = p1; p1 = row;
  }
  return p1[b.length];
}
const allowed = (n) => (n <= 6 ? 1 : n <= 11 ? 2 : 3);

// Closest names in the directory. Everyone at the best distance is returned, in alphabetical order.
function closest(g, catalog) {
  // "kengriffeyjr" typed as one word: try it with the suffix split off as well.
  const tries = [g]; const m = g.words === 1 && !g.suffix && g.compact.match(/^(.{5,})(jr|sr|iii|ii)$/);
  if (m) tries.push({ ...g, compact: m[1], suffix: m[2] });
  let best = Infinity; let found = new Set();
  for (const t of tries) {
    const max = g.words === 1 ? Math.min(1, allowed(t.compact.length)) : allowed(t.compact.length);
    for (const d of catalog.directory) for (const f of d.forms) {
      let k = distance(t.compact, f.compact, max);
      if (k > max) continue;
      if (t.suffix && !catalog.meta.noSuffixes && f.suffix !== t.suffix) k += 0.5; // the right suffix wins a tie
      if (k < best) { best = k; found = new Set(); }
      if (k === best) found.add(d.name);
    }
  }
  return { names: [...found].sort((a, b) => a.localeCompare(b)), spacing: best < 1 };
}

export function matchName(raw, catalog) {
  const g = parseName(raw);
  if (!g.base) return { status: 'empty', message: "Type a player's first and last name." };
  let hits = catalog.byCompact.get(g.compact) ?? [];
  // Spaces in the wrong place ("davi dortiz", "miketrout") are a typo to confirm, not a match.
  hits = hits.filter((h) => h.forms.some((f) => f.compact === g.compact && f.base === g.base));
  // Prefer people listed under this name over people whose legal name happens to match.
  const listed = hits.filter((h) => h.listed.compact === g.compact);
  if (listed.length) hits = listed;
  // Lahman leaves Jr. and Sr. out of names. Then a suffix settles it only when one player is listed with that suffix;
  // otherwise the year is asked for instead.
  if (g.suffix) {
    const exact = hits.filter((h) => h.forms.some((f) => f.compact === g.compact && f.suffix === g.suffix));
    // The father of a listed "Jr." is often listed with no suffix at all.
    const father = g.suffix === 'sr' && hits.some((h) => h.listed.suffix === 'jr') ? hits.filter((h) => !h.listed.suffix) : [];
    hits = exact.length ? exact : father.length || !catalog.meta.noSuffixes ? father : hits;
  }
  if (g.debut) hits = hits.filter((h) => h.debut === g.debut);
  if (hits.length === 1) return { status: 'match', key: hits[0].id ?? `other:${hits[0].name}:${hits[0].debut ?? ''}`, id: hits[0].id, name: hits[0].name };
  if (hits.length > 1) {
    const years = hits.every((h) => h.debut);
    const son = hits.some((h) => h.listed.suffix === 'jr');
    return {
      status: 'ambiguous',
      message: 'More than one major leaguer has that name. Which one do you mean? No turn used.',
      options: [...new Set(hits.map((h) => (years ? `${h.name} (${h.debut})` : son && !h.listed.suffix ? `${h.name} Sr.` : h.name)))],
      ...(years ? { hint: 'The year is the season he debuted.' } : {}),
    };
  }
  const typed = String(raw).replace(/\s+/g, ' ').trim().slice(0, 60);
  const { names: near, spacing } = closest(g, catalog); // spacing: the letters are right, only the spaces or suffix are off
  if (near.length === 1) return { status: 'suggest', name: typed, options: near, message: `Did you mean to type “${near[0]}”? No turn used yet.`, words: g.words, spacing };
  if (near.length > 1 && near.length <= 5) return { status: 'suggest', name: typed, options: near, message: 'More than one player is close to that spelling. Which one do you mean? No turn used yet.', words: g.words };
  if (g.words < 2) return { status: 'incomplete', message: 'Use the full first and last name. No turn used.' };
  return { status: 'unknown', name: typed, message: "That name isn't in the loaded player list. Check the spelling and use the player's actual name, not a nickname. No turn used yet." };
}
