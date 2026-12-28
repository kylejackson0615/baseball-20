// Finds likely corrections for words the reader doesn't know. It only proposes text; the caller re-reads each proposal
// with the normal rules, so a correction can never reach an answer that a correctly typed question couldn't.
import { distance } from './names.js';
import { ADJECTIVES, PLACE_NAMES } from './places.js';

// Words that carry grammar, not facts. Only these may be corrected without asking.
const PLAIN = new Set('is was did does do has have had he his him the an in for of with on at as to from ever play played playing plays player season seasons year years career team teams game games single one win won winning hit hits hitting throw threw thrown throws throwing league major home run runs homers lead led least more than than most member born debut retire retired active during before after between currently still named award awards bases steal stole stolen strikeouts strikeout batting average pitcher pitchers hitter handed appear appeared career spend spent record recorded'.split(' '));
// Losing or gaining one of these flips the meaning.
const TURNS = new Set('not never only without except neither nor and or but exclusively solely'.split(' '));
const KNOWN = `${[...PLAIN].join(' ')} ${[...TURNS].join(' ')}
a i it they this that be been being who what when where any all also always both each every other others another different same multiple several exactly precisely over under above below least fewer less half majority percent first last final original debuted
pitch pitched pitching catcher catch caught shortstop outfield outfielder infield infielder baseman base left right center field fielder designated utility corner middle position primary primarily mainly mostly hitters batter bat batted bats arm lefty righty southpaw switch two way
mvp mvps cy young youngs rookie gold glove gloves silver slugger sluggers star stars allstar hall fame famer cooperstown inducted title titles ring rings champion champions championship championships trophy crown triple cycle perfect hitter
world series postseason playoff playoffs october
hr hrs homer homered rbi rbis sb avg era wins losses loss lose lost saves save saved shutout shutouts complete innings doubles double triples walks games strike struck out steals drive drove batters earned
american national al nl east central west eastern western division divisions leagues negro association leader
by into onto within until since per about
decade decades eighties nineties seventies sixties fifties forties thirties twenties century 1800s
inactive unsigned roster rosters majors bigs contract employed without teamless player active mlb professional pro job deal
turning age old seasons consecutive straight back row franchise franchises club clubs organization current now today retire finish finished end ended start started begin began
united states america japan dominican republic venezuela panama cuba puerto rico canada mexico colombia nicaragua south korea australia curacao aruba taiwan germany england ireland jamaica bahamas netherlands outside
starter starters starting starts start reliever relievers relief relieve relieved relieving bullpen rotation appearance appearances dh full transition transitioned moved move closer
${Object.keys({ ...ADJECTIVES, ...PLACE_NAMES }).filter((k) => k.length > 3).join(' ')}
dealt arrive arrived through via sent send off him join joined selected taken picked chosen buy bought sell trade traded trades trading sign signed signs drafted draft undrafted waivers waiver claimed claim released release sold purchased acquired agent agency free expansion rule round pick overall leave left return returned after being away amateur
side sides up premium diamond qualify qualified reach reached make made division pennant pennants winner winners won when they that which these those either past recent previous completed
no times time twice once new york prior earlier later joining joined going becoming moving`.split(/\s+/);
// Real words close to a word above. They are never quietly changed.
const REAL = new Set('pay lay stay pray bet let get met net pet set wet yet hat fat rat sat mat hate date late gate mate rate wine wife life wide hid hut hot nut put but cut gun fun sun run tan wan ran don son ton ham jam ram dam way day say may ray bay hay gay big pig dig bald gold cold told hold sold wear tear fear dear near year bear beer deer hear seem seen teen green white while whole black back pack park dark mark hurt hate hear heard here there then them these those cheat heat beat boat goat coat tall tail fall call ball wall small smell spell sell tell well bell married rich nice fire hire tire time team steam scream jets nets rams bucs bears eagles falcons hawks heat colts bulls kings wings hornets suns magic bills lions stealers raiders chiefs saints lakers better picker planet meta mints cabs cups cubes braces pacers butter roll role poll pole bass case race pace save sale same game name came fame peru iran iraq mali chad china india austria russia ukraine poland spain france sweden norway denmark finland greece turkey egypt kenya nigeria niger brazil chile bolivia ecuador guyana belize honduras guatemala slovakia slovenia'.split(' '));

const NAMES = new WeakMap(); const lastNames = (c) => { if (!NAMES.has(c)) NAMES.set(c, new Set(c.directory.map((d) => d.listed.base.split(' ').at(-1)))); return NAMES.get(c); };

// The first words, when they are a mangled "is he", "did he" and so on: "I she", "si he", "is ge", "di dhe", "i s he", "dose he".
// Only the space and one letter may be off. Every opening that fits is returned, and the caller reads each of them.
const VERBS = ['is', 'was', 'did', 'does', 'has', 'had']; const SUBJECT = new Set(['he', 'she', 'they', 'the', 'this', 'that', 'it', 'her', 'him', 'his']);
export function leads(r) {
  const w = r.split(' '); const out = new Map(); if (VERBS.includes(w[0]) && SUBJECT.has(w[1]) && !(w[0] === 'is' && w[1] === 'the')) return [];
  if (SUBJECT.has(w[1]) && w[0] !== 'i' && w[1] !== 'he') return [];
  for (const n of [1, 2, 3]) { if (w.length <= n) continue; const j = w.slice(0, n).join(''); if (j.length < 3 || j.length > 8) continue;
    for (const v of VERBS) { const d = distance(j, `${v}he`, 1); if (d <= 1 && !(n === 1 && d)) { const t = `${v} he ${w.slice(n).join(' ')}`; out.set(t, Math.min(d, out.get(t) ?? 9)); } } }
  const best = Math.min(...out.values()); return [...out].filter(([, d]) => d === best).map(([t]) => t);
}

export function corrections(r, catalog, limit = 24) {
  const vocab = new Set([...KNOWN, ...catalog.teamWords]); vocab.delete(''); const surnames = lastNames(catalog);
  const known = (t) => vocab.has(t) || /\d/.test(t);
  const words = r.split(' ');
  if (words.length > 40 || words.every(known)) return [];
  // Each slot is a list of { text, plain } to try.
  const slots = [];
  for (let i = 0; i < words.length; i++) {
    const t = words[i];
    if (known(t)) { slots.push([{ text: t, plain: true, sure: true }]); continue; }
    const list = []; const after = words[i + 1];
    // One word with a space in it ("ina ctive") before two words run together ("in a").
    if (after && !known(after) && t.length + after.length >= 6 && vocab.has(t + after)) { slots.push([{ text: t + after, plain: true, sure: true }]); i += 1; continue; }
    // "Is he Cather?" is a name. "Is he a cather?" isn't.
    const naming = (i === 0 || /^(?:he|she|is|was|it|with|than|like|named|called|against)$/.test(words[i - 1])) && surnames.has(t);
    const cut = naming ? null : segment(t, vocab); if (cut) list.push({ text: cut, plain: true, sure: true });
    if (t.length === 1) for (const v of ['an', 'he', 'in', 'is']) { if (v.includes(t)) list.push({ text: v, plain: true, sure: true }); }
    else {
      // A stray space: "yan kees", "di dhe". Join with the next word and read again.
      const next = words[i + 1];
      if (!cut && next && !/\d/.test(next)) { const j = t + next; const s = vocab.has(j) ? j : segment(j, vocab); if (s) { slots.push([{ text: s, plain: true, sure: true }]); i += 1; continue; } }
      const prev = slots.at(-1);
      if (!cut && prev?.length === 1 && i && known(words[i - 1]) && !/\d/.test(words[i - 1]) && vocab.has(words[i - 1] + t)) { prev[0] = { text: words[i - 1] + t, plain: true, sure: true }; continue; }
      const max = t.length >= 7 ? 2 : t.length >= 3 ? 1 : 0; const near = [];
      for (const v of vocab) { const d = t.length === 2 ? (v.length === 2 && v[0] === t[1] && v[1] === t[0] ? 1 : 9) : distance(t, v, max); if (d <= Math.max(max, 1) && v.length > 1 && (d < 2 || v[0] === t[0])) near.push([d, v]); }
      const best = Math.min(...near.map(([d]) => d));
      const top = near.filter(([d]) => d === best).map(([, v]) => v);
      const plain = !naming && !REAL.has(t) && top.every((v) => PLAIN.has(v)) && !near.some(([, v]) => TURNS.has(v));
      // Clear enough to fix without asking: one slip (two in a long word), no other reading (the caller checks), and not a word or name of its own.
      const sure = !REAL.has(t) && !naming && !near.some(([, v]) => TURNS.has(v)) && ((best === 1 && t.length >= 4) || (best === 2 && t.length >= 9 && top[0][0] === t[0]));
      for (const v of top) list.push({ text: v, plain, sure: plain || sure });
    }
    if (!list.length) return [];
    slots.push(list);
  }
  let out = [{ text: '', plain: true, sure: true }];
  for (const s of slots) { out = out.flatMap((o) => s.map((x) => ({ text: `${o.text} ${x.text}`.trim(), plain: o.plain && x.plain, sure: o.sure && x.sure }))); if (out.length > limit * 8) return []; }
  return out.slice(0, limit * 4);
}

// Splits run-together words ("ishe", "didheplay") into the fewest known words. The letters never change.
function segment(t, vocab) {
  if (t.length < 3) return null;
  const best = [[]];
  for (let i = 1; i <= t.length; i++) {
    for (let j = 0; j < i; j++) {
      const w = t.slice(j, i);
      if (!best[j] || !(w === 'a' || (w.length > 1 && vocab.has(w)))) continue;
      if (!best[i] || best[j].length + 1 < best[i].length) best[i] = [...best[j], w];
    }
  }
  const s = best[t.length]; return s && s.length > 1 && s.length <= 6 ? s.join(' ') : null;
}
