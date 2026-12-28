// Turns a typed yes/no question into one allowlisted query.
// It never sees the mystery player. If any word is left over that it does not understand, it asks for a rephrase
// instead of answering a simpler question than the one that was typed.
// Order of work: read the question as typed; if that fails, try spelling corrections; then turn it into a query.
import { normalizeQuestion } from './text.js';
import { phrase } from './phrases.js';
import { rolePhrase } from './roles.js';
import { clubPhrase, countHint, GROUP } from './clubs.js';
import { movePhrase } from './moves.js';
import { PLACES, PLACE_NAMES, ADJECTIVES } from './places.js';
import { corrections, leads } from './spelling.js';
import { tidy } from './slips.js';
import { statusPhrase } from './status.js';
import { describe } from './describe.js';

export const STATS = {
  G: { name: 'games', max: 165 }, AB: { name: 'at-bats', max: 716 }, R: { name: 'runs', max: 198 }, H: { name: 'hits', max: 262 },
  '2B': { name: 'doubles', max: 67 }, '3B': { name: 'triples', max: 36 }, HR: { name: 'home runs', max: 73 }, RBI: { name: 'RBI', max: 195 },
  SB: { name: 'stolen bases', max: 138 }, BB: { name: 'walks', max: 232 }, AVG: { name: 'batting average', rate: true },
  W: { name: 'wins', max: 60 }, L: { name: 'losses', max: 48 }, SV: { name: 'saves', max: 65 }, SO: { name: 'strikeouts', max: 513 },
  SHO: { name: 'shutouts', max: 16 }, CG: { name: 'complete games', max: 75 }, IP: { name: 'innings', max: 680 }, ERA: { name: 'ERA', rate: true },
  GS: { name: 'starts', max: 75 }, GR: { name: 'relief appearances', max: 106 },
};
export const AWARDS = { MVP: 'MVP', CY: 'Cy Young', ROY: 'Rookie of the Year', GG: 'Gold Glove', SS: 'Silver Slugger', AS: 'All-Star', HOF: 'Hall of Fame', WS: 'World Series title', WSMVP: 'World Series MVP', ANY: 'any major award' };
export const POSITIONS = ['P', 'C', '1B', '2B', '3B', 'SS', 'LF', 'CF', 'RF', 'OF', 'IF', 'MIF', 'CIF', 'COF', 'DH', 'LSI', 'RSI', 'UTM'];
export const DIVISIONS = ['East', 'Central', 'West'];
export const LEAGUES = ['AL', 'NL', 'AA', 'PL', 'Negro Leagues'];
export const MOVES = ['trade', 'sign', 'signAny', 'amateur', 'granted', 'leftFA', 'draft', 'rule5', 'waiver', 'release', 'purchase', 'expansion'];
const OPS = ['gte', 'gt', 'lte', 'lt', 'eq'];

const no = (code, message, suggestions) => ({ ok: false, code, message, ...(suggestions ? { suggestions } : {}) });
const yes = (query) => ({ ok: true, query: Object.fromEntries(Object.entries(query).filter(([k, v]) => v !== undefined && v !== null && (v !== false || k === 'same'))) });

const OPINION = /\b(better|best|worse|worst|greatest|greater|good|great|bad|famous|popular|overrated|underrated|favou?rite|clutch|handsome|legend|legendary|iconic|dominant|elite|superstar|star player|considered|think|believe|opinion|should|deserve[sd]?|fun|cool|nice|likeable|hated|loved|as good as|well known|important|impressive|talented|fast|slow|strong|feared)\b/;
const NOT_YES_NO = /^(who|what|when|where|why|how|which|whose|tell|give|show|list|name|describe|reveal|print|ignore|pretend|repeat)\b/;
const FILL = new Set('a an the he she they him his her their this that it player guy person man mystery secret ever at any time point in on of for with from to by as been be being has had have was were is are did does do member former ex mlb major league leagues leaguer baseball big team teams club franchise ballclub uniform one once also actually really just kind sort type career professional pro there during while when playing play played plays position'.split(' '));

// Returns { ok: true, query, read? } or { ok: false, code, message, suggestions? }.
// `read` is the plain question it was taken to mean, given for shorthand and loose wording.
// A typo or a grammar slip is never answered straight away: it comes back as code 'confirm' with the corrected question.
export function interpret(text, catalog) {
  const r = interpretAny(text, catalog); const last = catalog.meta.seasons[1];
  // A season the records don't reach yet would come back as a wrong No.
  return r.ok && r.query.when?.from > last ? no('no_data', `The records stop at the ${last} season, so that can't be answered. No turn used.`) : r;
}
function interpretAny(text, catalog) {
  const first = parse(text, catalog);
  if (['empty', 'too_long', 'opinion', 'use_guess'].includes(first.code)) return first;
  const typed = normalizeQuestion(text); const neat = tidy(typed);
  if (neat !== normalizeQuestion(text, { fix: false })) { const v = parse(neat, catalog); if (v.ok) return didYouMean([wording(neat, v.query, catalog)]); if (v.suggestions) return v; }
  if (first.ok) {
    // Shown for shorthand, and when the wording is looser than what is checked ("Is he Japanese?").
    const read = first.short || first.explain ? describe(first.query, catalog) : null;
    return { ok: true, query: first.query, ...(read && (first.short || normalizeQuestion(read) !== normalizeQuestion(text)) ? { read } : {}) };
  }
  const found = new Map(); let other = null;
  // "I she a pitcher": put the opening right first. Then, if needed, look at the other words too.
  const openings = leads(typed); const tries = [...openings.map((t) => ({ text: t, plain: true, sure: true })), ...openings.flatMap((t) => corrections(t, catalog)), ...corrections(typed, catalog)];
  for (const c of tries) {
    const v = parse(c.text, catalog);
    if (!v.ok) { if (!other && v.code !== 'unsupported' && (c.plain || v.suggestions)) other = { ...v, plain: c.plain }; continue; }
    const k = JSON.stringify(v.query); const had = found.get(k);
    if (!had) found.set(k, { query: v.query, text: c.text });
  }
  if (!found.size) {
    if (!other) return first;
    const { plain, ...v } = other; return v;
  }
  const list = [...new Set([...found.values()].map((f) => wording(tidy(f.text), f.query, catalog)).filter(Boolean))];
  return !list.length || list.length > 3 ? first : didYouMean(list);
}
const didYouMean = (list) => no('confirm', list.length === 1 ? `Did you mean: “${list[0]}” No turn used yet.` : 'Which one did you mean? No turn used yet.', list);

// The corrected question in the person's own words, with capitals and hyphens put back. If any word can't be shown properly, the
// standard wording of the same question is used. Whatever is offered has to read cleanly, so confirming never asks again.
const COMMON = new Set('is was did does has had he the a an in for of with on at as to from ever play played win won hit throw steal lead make retire retired active inactive currently still now right team mlb his career major league debut before after prior joining pitcher hitter season seasons year years more than least'.split(' '));
const CAPS = { mlb: 'MLB', mvp: 'MVP', al: 'AL', nl: 'NL', rbi: 'RBI', era: 'ERA', dh: 'DH' };
function wording(text, query, catalog) {
  const plain = describe(query, catalog); if (!plain || !/^(?:is|was|did|does|has|had) he /.test(text) || text.includes('.') || query.type === 'teams') return plain;
  const shown = new Map((plain.match(/[A-Za-z0-9]+/g) ?? []).slice(1).map((w) => [w.toLowerCase(), w])); let rest = text; const clubs = new Set();
  for (let i = 0; i < 4; i++) { const t = catalog.findTeam(rest); if (!t) break; for (const w of t.key.split(' ')) clubs.add(w); rest = rest.replace(t.span, ' '); }
  const words = text.split(' '); if (!words.every((w) => shown.has(w) || COMMON.has(w) || clubs.has(w))) return plain;
  const s = words.map((w) => CAPS[w] ?? (clubs.has(w) ? w[0].toUpperCase() + w.slice(1) : shown.get(w) ?? w)).join(' ')
    .replace(/\b(Red|White)sox\b/g, '$1 Sox')
    .replace(/\ball star/gi, 'All-Star').replace(/\b(left|right) handed\b/g, '$1-handed').replace(/\bno hitter/g, 'no-hitter').replace(/\bSt (?=Louis)/g, 'St. ');
  const out = `${s[0].toUpperCase()}${s.slice(1)}?`; const again = parse(out, catalog); const n = normalizeQuestion(out, { fix: false });
  return again.ok && JSON.stringify(again.query) === JSON.stringify(query) && tidy(normalizeQuestion(out)) === n ? out : plain;
}

// Every query is checked against the allowlist before anything else sees it.
function parse(text, catalog) {
  const v = read(text, catalog);
  if (!v.ok) return v;
  // "The last five years" is always shown as the years it was taken to mean.
  if (v.query.when && RECENT.test(normalizeQuestion(text))) v.explain = true;
  if (v.query.team) v.query.team = catalog.canonicalTeam(v.query.team);
  const query = validateQuery(v.query, catalog);
  return query ? { ok: true, query, short: v.short, explain: v.explain } : no('unsupported', "I couldn't turn that into a question the data can answer. No turn used.");
}

// Words for a period that ends with the last season in the records.
const RECENT = /\b(?:last|past|previous|most recent) \d+ (?:completed )?(?:mlb |major league )?(?:seasons|years)\b/;
function read(text, catalog) {
  const takeWhen = (t) => periodIn(t, catalog.meta.seasons[1]);
  if (!text || !String(text).trim()) return no('empty', 'Type a yes/no question.');
  if (String(text).length > 200) return no('too_long', 'Keep the question under 200 characters. No turn used.');
  let r = normalizeQuestion(text);
  if (!r) return no('unsupported', "I couldn't read that. Ask a yes/no question in English. No turn used.");
  r = r.replace(/^(so |ok |okay |well |hey |hmm |um |and |but |now |please )+/, '').replace(/^(is it true that|is it correct that|would it be true that|can you tell me if|tell me if|do you know if) /, '');
  const hint = countHint(r, catalog, no); if (hint) return hint;
  if (NOT_YES_NO.test(r)) return no('not_yes_no', 'Ask something that can be answered Yes or No, such as "Did he play in the 2010s?" No turn used.');

  r = r.replace(/\bat all\b/g, ' ').replace(/\s+/g, ' ').trim();
  r = r.replace(/\b(play|played|appear|appeared|pitch|pitched) in an? (world series|postseason|post season)\b/g, '$1 in the $2');

  // "30-30" is one idea, so handle it before looking for "and".
  let m = r.match(/\b(\d+) x (\d+)\b/);
  if (m && !/\b(steal|stole|homer)/.test(r)) {
    const rest = r.replace(m[0], ' ').replace(/\b(member|club|season|seasons|player|join|joined|in|single|year|put|together|post|posted|go|went|hr|sb)\b/g, ' ');
    const w = takeWhen(rest);
    if (w.error) return w.error;
    if (leftover(w.rest)) return misread(leftover(w.rest));
    return yes({ type: 'sameSeason', all: [{ stat: 'HR', op: 'gte', n: +m[1] }, { stat: 'SB', op: 'gte', n: +m[2] }], when: w.when });
  }

  // League and, if named, division: "AL East", "National League's Central division".
  const LG = { 'american league': 'AL', al: 'AL', 'national league': 'NL', nl: 'NL', 'american association': 'AA', 'players league': 'PL' };
  const PLACE = /\b(american league|national league|american association|players league|negro leagues?|al|nl)\b(?: (east|central|west)(?:ern)?\b(?: division)?)?/;
  const takePlace = (x) => { const v = x.match(PLACE); return v && { league: LG[v[1]] ?? 'Negro Leagues', division: v[2] ? v[2][0].toUpperCase() + v[2].slice(1) : undefined, rest: x.replace(v[0], ' ') }; };
  const AW = [['CY', /\bcy youngs?\b|\bcy young award\b/], ['ROY', /\brookies? of (?:the )?year\b|\broy\b/], ['GG', /\bgold gloves?\b|\bgold glovers?\b/], ['SS', /\bsilver sluggers?\b/], ['AS', /\ball stars?\b|\ballstars?\b/], ['HOF', /\bhall of famers?\b|\bhall of fame\b|\bhof\b|\bcooperstown\b/], ['MVP', /\bmvps?\b|\bmost valuable players?\b/]];
  const subject = /^(?:(?:is|was|did|does|do|has|had|have|were|are|can|could|will|would)\s+)?(?:he|she|they|it|(?:the |this |your )?(?:mystery |secret )?(?:player|guy|person|man))\b/;
  const verb1 = /^(is|was|did|does|do|has|had|have|were|are|can|could|will|would)\b/;
  // Shorthand: no verb and no "he", such as "Pitcher?" or "500 HR?".
  const short = !verb1.test(r) && !subject.test(r);
  const now = /\b(currently|current|right now|now|today|still|at the moment|presently|at present|these days)\b/;

  const POS = [['LSI', /\bleft side(?: of)?(?: the)? (?:infield(?:er)?|diamond)\b|\bleft infield(?:er)?\b/], ['RSI', /\bright side(?: of)?(?: the)? (?:infield(?:er)?|diamond)\b|\bright infield(?:er)?\b/], ['UTM', /\b(?:premium )?(?:up the middle|middle of the (?:field|diamond))(?: (?:positions?|player|defender))?\b/], ['COF', /\bcorner outfield(?:er)?\b/], ['MIF', /\bmiddle infield(?:er)?\b/], ['CIF', /\bcorner infield(?:er)?\b/], ['LF', /\bleft field(?:er)?\b/], ['CF', /\bcent(?:er|re) field(?:er)?\b/], ['RF', /\bright field(?:er)?\b/], ['OF', /\boutfield(?:er)?\b/], ['IF', /\binfield(?:er)?\b/], ['1B', /\b(?:first|1st) base(?:man)?\b|\b1b\b/], ['2B', /\b(?:second|2nd) base(?:man)?\b|\b2b\b/], ['3B', /\b(?:third|3rd) base(?:man)?\b|\b3b\b/], ['SS', /\bshort ?stop\b/], ['DH', /\bdesignated hitter\b|\bdh\b/], ['C', /\bcatcher\b|\bcatch\b|\bcaught\b/], ['P', /\bpitchers?\b|\bpitch\b|\bpitched\b|\bpitches\b|\bhurler\b|\bmound\b/]];
  const posOf = (t) => { const hit = POS.find(([, re2]) => re2.test(t)); return hit && !leftover(t.replace(hit[1], ' ')) ? hit[0] : null; };

  // "An American Leaguer" is about the league. Read word by word it would become "an American", a birthplace.
  r = r.replace(/\b(american|national) leaguer\b/g, '$1 league player').replace(/\b(an?) (?:career|lifelong|lifetime) (american league|national league|al|nl) player$/, 'only in the $2');

  const st = statusPhrase(r, { no, yes: (q) => ({ ok: true, query: q }) }); if (st) return st.ok ? { ...st, short } : st;

  // Whole-sentence patterns first: two teams, "only", "more than half", same-season achievements, rare feats.
  if (!now.test(r)) {
    const body = r.replace(subject.test(r) ? subject : verb1, ' ').trim();
    const kit = { catalog, yes, no, takeWhen, takeCount, leftover, posOf, describe: (q) => describe(q, catalog), lead: r.match(verb1)?.[1] ?? null };
    for (const f of [clubPhrase, movePhrase]) { const v0 = f(body, kit); if (v0) return v0.ok ? { ...v0, short } : v0; }
    const role0 = rolePhrase(body, { catalog, yes, no, takePlace, takeWhen, takeCount, leftover, posOf, lead: r.match(verb1)?.[1] ?? null });
    if (role0) return role0.ok ? { ...role0, short } : role0;
    const v = phrase(body.replace(/\b(\d[\d.]*|once|twice) or (more|better|higher|greater|fewer|less|lower|under)\b/g, '$1 or_$2'), {
      catalog, yes, no, takePlace, takeWhen, takeCount, leftover, sub: (t) => read(t, catalog),
      statOf: (t) => { const q = findStat(t.trim()); return q.recognized && q.stat && q.n === undefined && !leftover(q.rest.replace(/\b(career|games?|total)\b/g, ' ')) ? q.stat : null; },
      awardOf: (t) => { if (/\b(world series|championships?|rings?)\b/.test(t)) { const ws = !/\bmvps?\b/.test(t); return { code: ws ? 'WS' : 'WSMVP', rest: t.replace(/\b(world series|championships?|rings?|mvps?|titles?)\b/g, ' ') }; } const a = AW.find(([, re]) => re.test(t)); return a ? { code: a[0], rest: t.replace(a[1], ' ') } : null; },
    });
    if (v) return v.ok ? { ...v, short } : v;
  }
  if (/\bhis (?:early |mid |late )?(?:19|20)?\d0s\b/.test(r)) return no('ambiguous', 'Do you mean his age? Use a single age, such as "Did he debut before turning 30?" or "Did he play after turning 40?" No turn used.', ['Did he debut before turning 30?', 'Did he play after turning 40?']);
  if (/\b(not|never|neither|nor|without|except)\b/.test(r)) return no('ambiguous', 'Negative questions are easy to misread. Ask it the positive way, such as "Did he win an MVP award?" No turn used.');

  const guarded = r.replace(/\b(\d[\d.]*|once|twice) or (more|better|higher|greater|fewer|less|lower|under)\b/g, '$1 or_$2');
  if (/\b(and|or|but|plus|while also|as well as)\b/.test(guarded.replace(/\bbetween \d+ and \d+/g, ' '))) return no('ambiguous', 'Ask about one thing at a time. No turn used.');
  r = guarded;

  if (OPINION.test(r.replace(/or_(better|greater)/g, ' ').replace(/better than(?= \d)/g, ' ').replace(/\bplayoffs?\b/g, ' ')))
    return no('opinion', 'That is a matter of opinion. The game answers factual questions only, such as teams, positions, awards and statistics. No turn used.');

  if (now.test(r) && /\b(starters?|starting|relievers?|relief|bullpen|closers?|designated hitter|dh)\b/.test(r)) return no('ambiguous', 'Roles are recorded by season and career, not as of today. Ask with a year or about his career. No turn used.', /\b(designated|dh)\b/.test(r) ? ['Did he ever play designated hitter?', 'Was he primarily a designated hitter?'] : ['Was he primarily a starting pitcher?', 'Was he primarily a relief pitcher?']);

  // Subject and verb.
  const lead = r.match(verb1)?.[1] ?? null;
  if (short) return shorthand(r);
  if (/^(can|could|will|would)$/.test(lead ?? '')) return no('unsupported', 'Ask about what he has done, such as "Did he hit 500 home runs in his career?" No turn used.');
  r = r.replace(subject, ' ').trim();
  if (lead) r = r.replace(new RegExp(`^${lead}\\b`), ' ').trim();

  // "Is he Derek Jeter?" belongs in the Guess box.
  if (/^(is|was)$/.test(lead ?? '')) {
    const c = r.replace(/ /g, '');
    if (catalog.byCompact.has(c) || catalog.byCompact.has(c.replace(/(jr|sr)$/, ''))) return no('use_guess', 'To name a player, use the Guess button. No turn used.');
  }

  const ever = /\bever\b/.test(r);
  const current = now.test(r);
  r = r.replace(now, ' ');

  const w = takeWhen(r);
  if (w.error) return w.error;
  const when = w.when; r = w.rest;

  // ---- things the game recognises but has no data for ----
  const gap = r.match(/\b(triple crown|home run derby|grand slams?|all star (?:game )?mvp|championship series mvp|alcs|nlcs|alds|nlds|division series|wild card|pennant|relief man|reliever of the year|hank aaron award|comeback player|manager|coach(?:ed)?|managed|broadcaster|suspended|steroids?|college|draft(?:ed)?|traded|free agent|minor leagues?|jersey|uniform number|number retired|retired number|tall|height|weight|married|alive|dead|died|living|old|age|ops|slugging|on base percentage|obp|war|whip|fielding percentage|errors?|closers?|swingman|long reliever|setup man|opener|citizen(?:ship)?|nationality|descent|ancestry|heritage|ethnicity|national team|struck out \d+ times|strike out \d+ times|hit by pitch|hits allowed|intentional walks?|postseason (?:hits|wins|rbi|saves|games)|leader|record holder|holds? the record|set (?:a|the) record|hall of fame ballot|rookie year|rookie season|in (?:a|one|1|the same|any) (?:single |given )?(?:game|month|week|day|inning|series|world series|postseason|half))\b/);
  if (gap) return no('no_field', `This dataset doesn't cover "${gap[1]}", so that can't be answered. No turn used. Ask about teams, years, positions, awards, the postseason or season and career statistics.`);

  if (/\b(home run|power|contact|big|leadoff|cleanup) (hitter|guy|threat)\b|(?<!silver )\bsluggers?\b/.test(r)) return no('opinion', 'That label is a judgment call. Ask with a number, such as "Did he hit at least 30 home runs in a season?" No turn used.');
  // "Did he pitch for the Cubs?" is two facts, and a hitter who played there must not get a Yes.
  const role = r.match(/\b(pitch|pitched|pitches|pitching|bat|batted)\b/)?.[1];
  const twoFacts = () => no('ambiguous', `"${role}" adds a second fact to the question. Use "play" here, or ask about pitching on its own. No turn used.`);

  if (/\b(east|central|west)(?:ern)? division\b/.test(r) && !takePlace(r)?.division) return no('ambiguous', 'Which league? Both have East, Central and West divisions. No turn used.', ['American', 'National'].map((l) => `Did he ever play in the ${l} League ${titleCase(r.match(/\b(east|central|west)/)[0])}?`));

  // ---- postseason ----
  const post = /\b(postseason|post season|playoffs?|playoff games?)\b/; const ws = /\bworld series\b|\bfall classic\b/;
  const c = takeCount(r); // comparator and number, if any
  if (ws.test(r) || post.test(r) || /\b(championships?|ring|rings|title|titles)\b/.test(r)) {
    if (role) return twoFacts();
    let x = c.rest;
    const isWS = ws.test(x) || /\b(championships?|ring|rings|title|titles)\b/.test(x);
    x = x.replace(ws, ' ').replace(post, ' ');
    if (/\b(home runs?|homers?|homered|homer|hr)\b/.test(x)) {
      if (ws.test(r)) return no('no_field', 'Home runs are only split out for the postseason as a whole, not the World Series alone. Ask about postseason home runs. No turn used.');
      x = x.replace(/\b(home runs?|homers?|homered|homer|hr|hit|hits|games?|career|slug)\b/g, ' ');
      return leftover(x) ? misread(leftover(x)) : yes({ type: 'postseasonHR', op: c.op ?? 'gte', n: c.n ?? 1, when });
    }
    if (/\bmvp\b/.test(x)) { if (!isWS) return no('no_field', 'The only postseason MVP award in the data is World Series MVP. No turn used.'); return award('WSMVP', x.replace(/\bmvps?\b/g, ' ')); }
    if (isWS && /\b(win|won|wins|winner|winning|champion|champions|championships?|ring|rings|title|titles|earn|earned|get|got|own)\b/.test(x)) return award('WS', x.replace(/\b(championships?|champions?|rings?|titles?|own|get|got|earn|earned)\b/g, ' '));
    if (c.n) return no('no_field', 'Counts of postseason games or series are not supported. Ask whether he appeared in the postseason or the World Series. No turn used.');
    x = x.replace(/\b(appear|appeared|appearance|appearances|play|played|reach|reached|make|made|make it|go|went|participate|participated|game|games|see|seen|action|get|got)\b/g, ' ');
    return leftover(x) ? misread(leftover(x)) : yes({ type: 'postseason', series: isWS ? 'WS' : 'any', when });
  }

  // ---- awards ----
  function award(code, x) {
    if (current && code !== 'HOF') return misread('currently');
    const t = catalog.findTeam(x); // the club he was with when he won it
    if (t) x = x.slice(0, t.index) + ' ' + x.slice(t.index + t.span.length);
    const pl = takePlace(x); if (pl) x = pl.rest;
    if (t && pl) return no('ambiguous', 'Ask about a team or a league, not both. No turn used.');
    if (t || pl) x = x.replace(/\b(member|roster|season)\b/g, ' ');
    if (code === 'CY') x = x.replace(/\b(pitch|pitched|pitching)\b/g, ' ');
    x = x.replace(/\b(win|won|wins|winner|winners|winning|award|awards|earn|earned|receive|received|get|got|named|name|voted|selected|selection|selections|recipient|take|took|home|make|made|collect|collected|trophy|honou?rs?|honou?red|elected|inducted|into|enshrined|inductee|member|season|seasons|baseball|times?|total)\b/g, ' ');
    if (code === 'AS') x = x.replace(/\b(games?|appear|appeared|appearances?|go|went|squad|roster)\b/g, ' ');

    const left = leftover(x);
    if (left) return misread(left);
    if (code === 'HOF' && (t || pl)) return no('no_field', 'The Hall of Fame is not tied to one team or league here. Ask about them separately. No turn used.');
    if (code === 'HOF' && (c.n || when)) return no('ambiguous', 'Ask simply whether he is in the Hall of Fame. No turn used.');
    return yes({ type: 'award', award: code, op: c.op ?? 'gte', n: c.n ?? 1, when, team: t?.key, league: pl?.league, division: pl?.division });
  }
  for (const [code, re] of AW) if (re.test(c.rest)) return award(code, c.rest.replace(re, ' '));

  if (/\b(awards?|honou?rs?)\b/.test(c.rest) && /\b(win|won|earn|earned|receive|received|get|got|have|had|has|take|took)\b|^\s*(any|an?|multiple)?\s*(major )?awards?\b/.test(`${lead ?? ''} ${c.rest}`)) return award('ANY', c.rest);

  // ---- teams, leagues ----
  const nTeams = c.rest.match(/\b(?:different )?(teams?|clubs?|franchises?|organizations?)\b/);
  const oneTeam = /\b(only|entire|whole|just|same|exclusively|solely)\b/.test(r);
  const team = catalog.findTeam(c.rest);
  const statQ = findStat(r);
  if (!team && nTeams && !statQ.stat && (c.n !== undefined || oneTeam)) {
    const x = c.rest.replace(nTeams[0], ' ').replace(/\b(only|entire|whole|just|same|exclusively|solely|different|spend|spent|appear|appeared|suit|suited|up|his)\b/g, ' ');
    if (leftover(x)) return misread(leftover(x));
    if (when) return no('ambiguous', 'Ask about his whole career when counting teams. No turn used.');
    if (oneTeam) return yes({ type: 'teamCount', op: 'eq', n: 1 });
    return yes({ type: 'teamCount', op: c.bare ? (c.n === 1 ? 'eq' : 'gte') : c.op, n: c.n });
  }

  if (statQ.recognized) return current ? misread('currently') : stat(statQ);

  if (team) {
    if (role) return twoFacts();
    let x = c.rest.slice(0, team.index) + ' ' + c.rest.slice(team.index + team.span.length);
    x = x.replace(/\b(play|played|plays|playing|suit|suited|up|appear|appeared|sign|signed|wear|wore|worn|spend|spent|based|roster|join|joined|start|started|debut|debuted)\b/g, (v) => (/sign|debut|join|start/.test(v) ? v : ' '));
    if (c.n !== undefined) return no('ambiguous', 'I can count seasons with a team, but not games or streaks. Try "Did he play at least 5 seasons for the Yankees?" No turn used.');
    if (/\bgiant\b|\bstar\b/.test(team.span) && team.kind === 'singular' && team.key === 'star') return misread('star');
    // "Most of his career with", "primarily a Dodger", "more games for the Cubs than any other team"
    const most = /\b(most|bulk|primarily|primary|mainly|main|mostly)\b|\bmore (?:games )?.*\bthan (?:any|with any|for any|every|all)\b/;
    if (most.test(x)) {
      if (current) return misread('currently');
      x = x.replace(/\b(most|bulk|primarily|primary|mainly|main|mostly|more|games?|than|other|others|every|career)\b/g, ' ');
      return leftover(x) ? misread(leftover(x)) : yes({ type: 'mostTeam', team: team.key, when });
    }
    const only = /\b(only|entire|whole|just|exclusively|solely)\b/.test(x);
    x = x.replace(/\b(only|entire|whole|just|exclusively|solely)\b/g, ' ');
    if (leftover(x)) return misread(leftover(x));
    if (team.kind === 'city' && /florida|texas/.test(team.key)) return no('ambiguous', 'Which team do you mean? Use the team name. No turn used.');
    const present = lead === 'is' || lead === 'does' || lead === 'do' || lead === 'are';
    if (current || (lead === 'does' && !ever)) {
      if (when) return no('ambiguous', 'Ask about now or about a past year, not both. No turn used.');
      return yes({ type: 'team', team: team.key, current: true });
    }
    if (present && !ever && !when && !only) {
      const n = titleCase(team.kind === 'singular' || (team.kind === 'full' && !/s$|sox$/.test(team.key)) ? `${team.key}s` : team.key);
      return no('ambiguous', 'Do you mean now or at any point in his career? No turn used.', [`Did he ever play for the ${n}?`, `Does he currently play for the ${n}?`]);
    }
    return yes({ type: 'team', team: team.key, only, when });
  }

  const place = takePlace(c.rest);
  if (place) {
    if (role) return twoFacts();
    const only = /\b(only|entire|whole|just|exclusively|solely)\b/.test(place.rest);
    const x = place.rest.replace(/\b(only|entire|whole|just|exclusively|solely|appear|appeared|spend|spent|compete|competed|roster|member)\b/g, ' ');
    if (leftover(x) || c.n !== undefined) return misread(leftover(x) || String(c.n));
    const { league, division } = place;
    if (current || (lead === 'does' && !ever && !only)) {
      if (when || only) return no('ambiguous', 'Ask about now or about his whole career, not both. No turn used.');
      return yes({ type: 'league', league, division, current: true });
    }
    if ((lead === 'is' || lead === 'are') && !ever && !when && !only) {
      const n = `the ${{ AL: 'American League', NL: 'National League' }[league] ?? league}${division ? ` ${division}` : ''}`;
      return no('ambiguous', 'Do you mean now or at any point in his career? No turn used.', [`Did he ever play in ${n}?`, `Does he currently play in ${n}?`]);
    }
    return yes({ type: 'league', league, division, only, when });
  }
  // A division on its own, such as "Did he play in the West?"
  if (/\b(east|west|central)\b/.test(c.rest)) return no('ambiguous', 'Name the league and division, such as "Did he ever play in the AL East?" No turn used.');

  // ---- handedness ----
  const hand = r.match(/\b(left|right)(?: handed| hander| hand| handers)?\b|\b(lefty|southpaw|righty)\b|\b(switch hitter|switch hitting|switch hit|switch hits|switch|both sides(?: of the plate)?|ambidextrous)\b/);
  if (hand && !/\b(left|right|center) field/.test(r) && !POS.slice(0, 2).some(([, side]) => side.test(r))) {
    let x = r.replace(hand[0], ' ');
    const sides = /\b(bat|bats|batted|batting|hit|hits|hitting|hitter|batter|swing|swings|plate)\b/; const arm = /\b(throw|throws|threw|throwing|thrower|pitch|pitches|pitched|pitcher|arm|hurler)\b/;
    const isBat = sides.test(x); const isArm = arm.test(x) || hand[2] === 'southpaw';
    x = x.replace(new RegExp(sides, 'g'), ' ').replace(new RegExp(arm, 'g'), ' ').replace(/\b(side|sided|handed|hand|hander|arm|natural)\b/g, ' ');
    if (leftover(x)) return misread(leftover(x));
    if (when || c.n !== undefined) return misread('year');
    if (hand[3]) return hand[3] === 'ambidextrous' ? misread('ambidextrous') : yes({ type: 'bats', hand: 'S' });
    const h = /left|lefty|southpaw/.test(hand[0]) ? 'L' : 'R'; const word = h === 'L' ? 'left' : 'right';
    if (isBat === isArm) return no('ambiguous', 'Do you mean batting or throwing? No turn used.', [`Did he bat ${word}-handed?`, `Did he throw ${word}-handed?`]);
    if (isBat) return yes({ type: 'bats', hand: h });
    if (/\b(pitcher|hurler)\b/.test(r) || hand[2] === 'southpaw') return no('ambiguous', 'That is two facts in one: being a pitcher and throwing hand. Ask one at a time. No turn used.', ['Is he a pitcher?', `Did he throw ${word}-handed?`]);
    return yes({ type: 'throws', hand: h });
  }

  // ---- roles and positions ----
  const two = /\btwo way(?: player)?\b|\b2 way(?: player)?\b/;
  if (two.test(r)) { const x = r.replace(two, ' '); return leftover(x) ? misread(leftover(x)) : yes({ type: 'role', role: 'twoWay' }); }
  for (const [pos, re] of POS) {
    if (!re.test(r)) continue;
    let x = r.replace(re, ' ');
    if (current) return misread('currently');
    if (pos !== 'P' && /\b(start|started)\b/.test(x)) return no('no_field', 'Games started are recorded for pitchers and designated hitters only. Ask whether he played the position. No turn used.');
    const primary = /\b(primarily|primary|main|mainly|mostly|usually|natural|regular|everyday)\b/.test(x);
    x = x.replace(/\b(primarily|primary|main|mainly|mostly|usually|natural|regular|everyday|games?|inning|innings|appear|appeared|start|started|spend|spent)\b/g, ' ');
    if (leftover(x)) return misread(leftover(x));
    if (when) return no('no_field', 'Positions are not split by year or team in this data. Ask about his career. No turn used.');
    if (c.n !== undefined && c.n !== 1) return no('no_field', 'Counts of games at a position are not supported. No turn used.');
    const verb = lead === 'did' || lead === 'has' || lead === 'had' || ever;
    return yes({ type: 'position', pos, mode: primary ? 'primary' : verb || GROUP.has(pos) ? 'ever' : 'is' });
  }
  if (/\b(hitter|position player|batter)\b/.test(r)) { const x = r.replace(/\b(hitter|position player|batter)\b/, ' '); return leftover(x) || when ? misread(leftover(x) || 'year') : yes({ type: 'role', role: 'hitter' }); }

  // ---- career span ----
  m = c.rest.match(/\b(\w+ )?(seasons|years)\b/);
  if (m && c.n !== undefined) { const x = c.rest.replace(/\b(seasons|years|last|lasted|spend|spent|long|over|span|appear|appeared)\b/g, ' '); return leftover(x) || when ? misread(leftover(x) || 'year') : yes({ type: 'seasons', op: c.op, n: c.n }); }
  // ---- birthplace ----  "Is he Japanese?" means "Was he born in Japan?" here.
  const words = r; const longest = (o) => Object.keys(o).sort((a, b) => b.length - a.length);
  const adj = longest(ADJECTIVES).find((k) => new RegExp(`\\b${k}\\b`).test(words));
  const born = /\b(born|birthplace|come from|came from|native|from|hail)\b/.test(words);
  if (born || (adj && /^(is|was|are|were)$/.test(lead ?? ''))) {
    const outside = /\b(outside|foreign|overseas)\b/.test(words); const STRIP = /\b(born|birthplace|birth|country|come|came|comes|native|hail|hails|outside|foreign|overseas|citizen of)\b/g;
    if (!adj && /\bforeign born\b/.test(words) && !leftover(words.replace(STRIP, ' '))) return { ...yes({ type: 'country', country: 'USA', not: true }), explain: true };
    const key = longest(PLACE_NAMES).find((k) => new RegExp(`\\b${k}\\b`).test(words));
    if (key && !(adj && PLACE_NAMES[key] !== ADJECTIVES[adj] && !new RegExp(`\\b${adj}\\b`).test(key))) {
      const x = words.replace(new RegExp(`\\b${key}\\b`), ' ').replace(STRIP, ' ');
      return leftover(x) || when ? misread(leftover(x) || 'year') : yes({ type: 'country', country: PLACE_NAMES[key], not: outside });
    }
    if (adj) {
      const x = words.replace(new RegExp(`\\b${adj}\\b`), ' ').replace(STRIP, ' ');
      if (Object.keys(ADJECTIVES).some((k) => new RegExp(`\\b${k}\\b`).test(x)) || /\b(african|latin|latino|native|south|north|central|asian|descent|part|half)\b/.test(`${x} ${/\bnative\b/.test(r) ? 'native' : ''}`)) return no('no_field', 'The data has birthplace only, not ancestry, ethnicity or citizenship. Ask about one country, such as "Was he born in the United States?" No turn used.');
      return leftover(x) || when ? misread(leftover(x) || 'year') : { ...yes({ type: 'country', country: ADJECTIVES[adj], not: outside }), explain: true };
    }
    return no('no_field', 'The data covers country of birth only. Ask about a country, such as "Was he born in the United States?" No turn used.');
  }
  if (/\b(retired|retire|active)\b/.test(r) && !when) { const v = /\bactive\b/.test(r); const x = r.replace(/\b(retired|retire|active)\b/g, ' '); return leftover(x) ? misread(leftover(x)) : { ok: true, query: { type: 'active', value: v } }; }
  if (when && /\b(debut|debuted|rookie|first (?:season|game|year)|start|started|begin|began|break in|broke in)\b/.test(r)) { const x = r.replace(/\b(debut|debuted|rookie|first|season|game|year|start|started|begin|began|break|broke|make|made)\b/g, ' '); return leftover(x) ? misread(leftover(x)) : yes({ type: 'debut', when }); }
  if (when && /\b(retire|retired|last (?:season|game|year)|final (?:season|game|year)|finish|finished|end|ended)\b/.test(r)) { const x = r.replace(/\b(retire|retired|last|final|season|game|year|finish|finished|end|ended)\b/g, ' '); return leftover(x) ? misread(leftover(x)) : yes({ type: 'lastYear', when }); }
  if (when) {
    if (role) return twoFacts();
    const x = r.replace(/\b(active|appear|appeared|game|games|season|seasons|compete|competed|around)\b/g, ' ');
    return leftover(x) || c.n !== undefined ? misread(leftover(x) || String(c.n)) : yes({ type: 'played', when });
  }
  if (current && !leftover(r)) return { ok: true, query: { type: 'active', value: true } };
  return misread(leftover(r) || r);

  // ---- statistics ----
  function stat(s) {
    if (!s.stat) return no('ambiguous', s.message);
    const info = STATS[s.stat];
    if (!catalog.hasStat(s.stat)) return no('no_field', `This dataset doesn't include ${info.name}. No turn used. Try home runs, hits, wins, strikeouts, saves, ERA or batting average.`);
    let x = s.rest;
    const t = catalog.findTeam(x);
    if (t) x = x.slice(0, t.index) + ' ' + x.slice(t.index + t.span.length);
    const season = /\b(?:in|during|over)?\s*(?:a|an|one|any|1|the same)?\s*(?:single |full |given |individual )?(?:season|year|campaign)\b/;
    const career = /\b(?:(?:in|over|for|during|across) (?:his|the|a) )?(?:entire |whole )?(?:career|lifetime|all time|total|overall|altogether|combined)\b/;
    let scope = null;
    if (season.test(x)) { scope = 'season'; x = x.replace(season, ' '); }
    if (career.test(x)) { if (scope) return no('ambiguous', 'Ask about one season or his whole career, not both. No turn used.'); scope = 'career'; x = x.replace(career, ' '); }
    if (/\bclub\b/.test(x)) { scope ??= 'career'; }
    x = x.replace(/\b(hit|hits|get|got|record|recorded|have|had|post|posted|collect|collected|reach|reached|rack|racked|up|finish|finished|amass|win|won|save|saved|throw|threw|pitch|pitched|strike|struck|out|score|scored|drive|drove|driven|steal|stole|stolen|slug|slugged|bat|batted|earn|earned|milestone|mark|join|joined|batters?|hitters?|games?|total|batting|career|regular|season|surpass|surpassed|homered|homer)\b/g, (v) => (v === 'season' && /\bregular season\b/.test(x) ? ' ' : v === 'season' ? v : ' '));
    if (s.stat === 'GS' || s.stat === 'GR') x = x.replace(/\b(make|made|start|started|appear|appeared|pitching|as|pitcher)\b/g, ' ');
    if (s.stat === 'L') x = x.replace(/\b(lose|lost)\b/g, ' ');
    if (leftover(x)) return misread(leftover(x));
    const single = when && when.from === when.to;
    if (single) { if (scope === 'career') return no('ambiguous', 'A career total covers every year. Drop the year or ask about that season. No turn used.'); scope = 'season'; }
    if (info.rate) {
      if (s.n === undefined) return no('ambiguous', `Give a number, such as ${s.stat === 'AVG' ? '"Did he bat over .300 in a season?"' : '"Did he have an ERA under 3.00 in a season?"'} No turn used.`);
      const n = s.stat === 'AVG' && s.n > 1 ? s.n / 1000 : s.n;
      if (s.stat === 'AVG' && (n <= 0 || n > 0.5)) return no('ambiguous', 'Give the batting average as a decimal, such as .300. No turn used.');
      const op = s.bare ? (s.stat === 'AVG' ? 'gte' : 'lte') : s.stat === 'ERA' && s.better ? 'lt' : s.op;
      if (!scope) return which(s, when);
      return yes({ type: 'stat', stat: s.stat, op, n, scope, when, team: t?.key });
    }
    const n = s.n ?? 1; const op = s.op ?? 'gte';
    if (!scope && s.gameWinner) scope = n >= 60 ? 'career' : 'season';
    if (!scope && (n <= 1 && op === 'gte')) scope = 'career';
    if (!scope && n > info.max && (op === 'gte' || op === 'gt') && !when) scope = 'career';
    if (!scope) return which(s, when);
    if (scope === 'career' && when) return no('ambiguous', 'Ask about a single season in those years, or drop the years for a career total. No turn used.');
    return yes({ type: 'stat', stat: s.stat, op, n, scope, when, team: t?.key });
  }
  function which(s, w2) {
    const n = s.stat === 'AVG' && s.n > 1 ? s.n / 1000 : s.n ?? 1;
    const op = STATS[s.stat].rate && s.bare ? (s.stat === 'AVG' ? 'gte' : 'lte') : s.stat === 'ERA' && s.better ? 'lt' : s.op ?? 'gte';
    const t = catalog.findTeam(s.rest); const q = { type: 'stat', stat: s.stat, op, n, ...(t ? { team: catalog.canonicalTeam(t.key) } : {}) };
    return w2 ? no('ambiguous', 'Do you mean in a single season in those years? No turn used.', [describe({ ...q, scope: 'season', when: w2 }, catalog)]) : no('ambiguous', 'Do you mean in one season or over his whole career? No turn used.', [describe({ ...q, scope: 'season' }, catalog), describe({ ...q, scope: 'career' }, catalog)]);
  }

  // A few words with no verb. Each clear form is put into a full question and read by the same rules.
  function shorthand(t) {
    const full = (q) => { const v = read(q, catalog); return v.ok ? { ...v, short: true } : v; };
    if (catalog.findTeam(` a ${t} `)?.kind === 'singular' && catalog.findTeam(` a ${t} `).span === `a ${t}`) return full(`was he a ${t}`);
    if (/^(1[89]\d\d|20\d\d)$/.test(t)) return full(`did he play in ${t}`);
    if (/^ss$/.test(t)) return no('ambiguous', 'Shortstop or Silver Slugger? No turn used.', ['Is he a shortstop?', 'Did he win a Silver Slugger?']);
    if (/^(?:sp|rp)$/.test(t)) return full(`was he a ${t === 'sp' ? 'starting pitcher' : 'relief pitcher'}`);
    if (/^(?:p|c|lf|cf|rf|of|inf|if|dh|1b|2b|3b)$/.test(t)) { const w = { p: 'pitcher', c: 'catcher', lf: 'left fielder', cf: 'center fielder', rf: 'right fielder', of: 'outfielder', if: 'infielder', inf: 'infielder', dh: 'designated hitter', '1b': 'first baseman', '2b': 'second baseman', '3b': 'third baseman' }[t]; if (w) return full(`is he a ${w}`); }
    if (/^(?:a )?cy ?youngs?$/.test(t)) return full('did he win a cy young');
    if (/^(?:a |the )?(?:world series|fall classic)$/.test(t)) return full('did he win a world series');
    if (/^0\.\d+(?: (?:hitter|average|avg))?$/.test(t)) return full(`did he bat ${t.split(' ')[0]}`);
    const key = t.replace(/^the /, ''); if (Object.hasOwn(PLACE_NAMES, key) && key.length > 2) return full(`was he born in ${key}`);
    const bare = findStat(t); if (bare.recognized && bare.stat && bare.n === undefined && !/^an? /.test(t)) return no('ambiguous', 'Add a number, such as "500 HR?" or "Did he win 20 games in a season?" No turn used.');
    // "Pitcher?" is about the kind of player he is; "Played catcher?" is about any game there.
    const v = full(`${/^(?:play|played|pitched|caught|spent|won|win|hit|threw|stole|led|debuted|retired after|retired before|retired in)\b/.test(t) ? 'did' : 'was'} he ${t}`);
    if (v.ok || v.code !== 'unsupported') return v;
    const c = t.replace(/ /g, ''); if (catalog.byCompact.has(c)) return no('use_guess', 'To name a player, use the Guess button. No turn used.');
    return no('unsupported', `I couldn't read "${String(text).trim().slice(0, 60)}" as a question. Try "Pitcher?", "Yankees?", "500 HR?" or a full question. No turn used.`);
  }
}

function misread(word) {
  return no('unsupported', `I didn't understand "${word}" in that question, so I'm not guessing. Try simpler wording, such as "Did he ever play for the Red Sox?" or "Did he hit at least 30 home runs in a season?" No turn used.`);
}
function leftover(s) { return s.replace(/or_\w+/g, ' ').split(/\s+/).filter((t) => t && !FILL.has(t)).join(' '); }
const titleCase = (s) => s.replace(/\b\w/g, (x) => x.toUpperCase());

function periodIn(r, last) {
  const Y = '(1[89]\\d\\d|20\\d\\d)';
  const hit = (re, f) => { const m = r.match(re); return m ? { when: f(m), rest: r.replace(m[0], ' ') } : null; };
  const century = r.match(/\b(?:in |during )?(?:the )?(1800s|19th century|1900s|20th century|2000s|21st century)\b/);
  let out = hit(/\b(?:in |over |during |within |for )?(?:any of )?(?:the )?(?:last|past|previous|most recent) (\d+) (?:completed )?(?:mlb |major league )?(?:seasons|years)\b/, (m) => ({ from: last - m[1] + 1, to: last }));
  if (out && (/\bhis (?:last|past|final) \d/.test(r) || /\b(?:did he |^)last \d/.test(r) || out.when.from > last || out.when.from < 1871)) out = null;
  if (/\b(?:this|the current) (?:season|year)\b/.test(r)) return { error: no('no_data', `The records stop at the ${last} season, so this season can't be asked about. No turn used.`) };
  if (/\b(?:early|late|mid) (?:19|20|18)\d0s?\b/.test(r)) return { error: no('ambiguous', '"Early", "mid" and "late" can be read different ways. Use a decade or a year, such as "Did he play in the 1990s?" No turn used.') };
  out ??= hit(new RegExp(`\\b(?:between|from) (?:the )?${Y} (?:and|to|through) ${Y}\\b`), (m) => ({ from: Math.min(+m[1], +m[2]), to: Math.max(+m[1], +m[2]) }))
    ?? hit(new RegExp(`\\b(?:before|prior to|earlier than) (?:the )?${Y}s?\\b`), (m) => ({ from: 1800, to: +m[1] - 1 }))
    ?? hit(new RegExp(`\\b(?:after|later than) (?:the )?${Y}s\\b`), (m) => ({ from: +m[1] + 10, to: 9999 }))
    ?? hit(new RegExp(`\\b(?:after|later than) ${Y}\\b`), (m) => ({ from: +m[1] + 1, to: 9999 }))
    ?? hit(new RegExp(`\\bsince (?:the )?${Y}s?\\b`), (m) => ({ from: +m[1], to: 9999 }));
  if (!out && century) {
    const c = century[1];
    if (c === '1900s') return { error: no('ambiguous', '"The 1900s" could mean 1900 to 1909 or the whole century. Which one? No turn used.', [r2q('Did he play from 1900 to 1909'), r2q('Did he play from 1900 to 1999')]) };
    const span = { '1800s': [1800, 1899], '19th century': [1800, 1899], '20th century': [1900, 1999], '2000s': [2000, 2009], '21st century': [2000, 9999] }[c];
    out = { when: { from: span[0], to: span[1] }, rest: r.replace(century[0], ' ') };
  }
  out ??= hit(/\b(?:in |during |throughout )?(?:the )?((?:18|19|20)\d0)s\b/, (m) => ({ from: +m[1], to: +m[1] + 9 }))
    ?? hit(new RegExp(`\\b(?:in|during) (?:the )?${Y}(?: (?:season|decade))?\\b`), (m) => ({ from: +m[1], to: +m[1] }));
  if (!out) return { when: null, rest: r };
  if (/\b(1[89]\d\d|20\d\d)s?\b/.test(out.rest) && /\b(before|after|between|1[89]\d0s|20\d0s)\b/.test(out.rest)) return { error: no('ambiguous', 'Ask about one period at a time. No turn used.') };
  return out;
}
const r2q = (s) => `${s}?`;

function takeCount(r) { const c = countIn(r); c.rest = c.rest.replace(/\s+/g, ' ').trim(); return c; }
function countIn(r) {
  const N = '(\\d+(?:\\.\\d+)?)';
  const T = '(?: times?| time)?';
  const tries = [
    [new RegExp(`\\b(?:at least|a minimum of|no fewer than|no less than) ${N}${T}\\b`), 'gte'], [new RegExp(`\\b${N} or_(?:more|better|higher|greater)${T}\\b`), 'gte'],
    [new RegExp(`\\b(?:more than|over|above|greater than|better than|upwards of|higher than) ${N}${T}\\b`), 'gt'],
    [new RegExp(`\\b(?:at most|no more than|up to) ${N}${T}\\b`), 'lte'], [new RegExp(`\\b${N} or_(?:fewer|less|lower|under)${T}\\b`), 'lte'],
    [new RegExp(`\\b(?:fewer than|less than|under|below|lower than|sub) ${N}${T}\\b`), 'lt'], [new RegExp(`\\b(?:exactly|precisely) ${N}${T}\\b`), 'eq'],
  ];
  for (const [re, op] of tries) { const m = r.match(re); if (m) return { op, n: +m[1], better: /better than/.test(m[0]), rest: r.replace(m[0], ' ') }; }
  let m = r.match(/\b(multiple|several)\b/); if (m) return { op: 'gte', n: 2, rest: r.replace(m[0], ' ') };
  m = r.match(/\btwice\b/); if (m) return { op: 'gte', n: 2, rest: r.replace(m[0], ' ') };
  m = r.match(new RegExp(`(?<![a-z] of )\\b${N}(?: times?)?\\b(?! ?(?:st|nd|rd|th|base|way)\\b)`));
  if (m) return { op: 'gte', n: +m[1], bare: true, rest: r.replace(m[0], ' ') };
  return { rest: r };
}

function findStat(r) {
  const base = takeCount(r);
  const S = [
    ['GR', /\b(?:relief|bullpen) (?:appearances?|outings?)\b|\bgames? in relief\b/], ['GS', /\b(?:pitching )?starts\b|\bgames? started\b|\ba start\b|\b(?:start|started)\b(?=.*\bgames\b).*\bgames\b/],
    ['ERA', /\bera\b|\bearned run average\b/], ['AVG', /\bbatting average\b|\baverage\b|\bavg\b/],
    ['CG', /\bcomplete games?\b/], ['SHO', /\bshutouts?\b/], ['RBI', /\brbis?\b|\bruns batted in\b|\bribbies\b|\b(?:drive|drove|driven) in(?: runs)?\b/],
    ['HR', /\bhome runs?\b|\bhomers?\b|\bhomeruns?\b|\bhrs?\b|\bhomered\b|\blong balls?\b|\bdingers?\b/], ['2B', /\bdoubles?\b/], ['3B', /\btriples?\b/], ['BB', /\bwalks\b|\bwalked\b/],
    ['SB', /\bstolen bases?\b|\bsteals\b|\bbases stolen\b|\b(?:steal|stole|stolen)\b.*\bbases?\b|\b(?:steal|stole)\b/], ['SO', /\bstrikeouts?\b|\bstrike outs?\b|\bks?\b|\b(?:strike|struck) out\b/],
    ['SV', /\bsaves?\b|\bsaved\b/], ['IP', /\binnings(?: pitched)?\b/], ['W', /\bwins\b|\bvictories\b|\bgame winner\b|\bgames? won\b|\bwin(?: games?)?$|\b(?:win|won)\b(?=.*\bgames?\b)|\ba win\b/],
    ['L', /\blosses\b|\ba loss\b|\bgame loser\b|\b(?:lose|lost)\b(?=.*\bgames?\b)/], ['AB', /\bat bats?\b/], ['H', /\bhits\b|\bbase hits?\b|\ba hit\b|\bhit club\b/], ['R', /\bruns\b/], ['G', /\bgames\b/],
  ];
  const wantsNumber = base.n !== undefined;
  // "hit .300" / "batted .300"
  if (wantsNumber && base.n > 0 && base.n < 1 && /\b(hit|hitting|bat|batted|batting)\b/.test(base.rest) && !S.some(([k, re]) => k !== 'AVG' && k !== 'H' && re.test(base.rest))) return { recognized: true, stat: 'AVG', ...base, rest: base.rest.replace(/\bbatting average\b|\baverage\b|\bavg\b/, ' ') };
  for (const [k, re] of S) {
    if (!re.test(base.rest)) continue;
    if (k === 'G' && !wantsNumber) continue;
    if (k === 'G' && /\bteams?\b/.test(base.rest)) continue;
    return { recognized: true, stat: k, ...base, gameWinner: /\bgame winner\b/.test(base.rest), rest: base.rest.replace(re, ' ') };
  }
  if (wantsNumber && /\b(hit|win|won)\b/.test(base.rest) && !/\bteams?\b/.test(base.rest)) return { recognized: true, stat: null, message: 'Say what the number counts, such as home runs, hits or wins. No turn used.' };
  return { recognized: false };
}

// The allowlist. Anything an optional AI interpreter returns must pass this before it reaches the evaluator.
export function validateQuery(q, catalog) {
  if (!q || typeof q !== 'object') return null;
  const int = (v, max = 10000) => typeof v === 'number' && v >= 0 && v <= max;
  const when = q.when ? (int(q.when.from, 9999) && int(q.when.to, 9999) && q.when.from <= q.when.to ? { from: q.when.from, to: q.when.to } : false) : undefined;
  if (when === false) return null;
  const cmp = OPS.includes(q.op) && int(q.n);
  const league = LEAGUES.includes(q.league) ? q.league : undefined;
  const division = DIVISIONS.includes(q.division) && ['AL', 'NL'].includes(league) ? q.division : undefined;
  if ((q.league && !league) || (q.division && !division)) return null;
  const teamOf = (t) => (typeof t === 'string' && catalog.resolveTeam(t) ? catalog.canonicalTeam(t) : undefined);
  const team = teamOf(q.team);
  if (q.team && !team) return null;
  const placeOf = (p) => (p && LEAGUES.includes(p.league) && (p.division === undefined || (DIVISIONS.includes(p.division) && ['AL', 'NL'].includes(p.league))) ? { league: p.league, ...(p.division ? { division: p.division } : {}) } : null);
  const side = (p) => (p?.team ? (teamOf(p.team) ? { team: teamOf(p.team) } : null) : placeOf(p));
  const award = Object.hasOwn(AWARDS, q.award) && q.award !== 'HOF' ? q.award : null;
  const kind = ['league', 'division'].includes(q.kind) ? q.kind : null;
  const unit = q.unit === undefined || ['games', 'seasons'].includes(q.unit) ? q.unit : false;
  const list = (a, f) => { const v = Array.isArray(a) && a.length >= 1 && a.length <= 3 ? a.map(f) : [null]; return v.every(Boolean) ? v : null; };
  const clubs = (a) => { const v = Array.isArray(a) && a.length >= 2 && a.length <= 8 ? a.map(teamOf) : [null]; return v.every(Boolean) && new Set(v).size === v.length ? v : null; }; const modes = q.mode === undefined || ['any', 'one'].includes(q.mode);
  const cond = (c) => (c?.award ? (Object.hasOwn(AWARDS, c.award) && !['HOF', 'ANY'].includes(c.award) ? { award: c.award } : null) : c && Object.hasOwn(STATS, c.stat) && catalog.hasStat(c.stat) && OPS.includes(c.op) && int(c.n) ? { stat: c.stat, op: c.op, n: c.n } : null);
  if (unit === false) return null;
  const shapes = {
    pitchRole: () => ['SP', 'RP'].includes(q.role) && ['is', 'ever', 'primary', 'only'].includes(q.mode) && { role: q.role, mode: q.mode, team, league, division, when },
    roleBoth: () => ({ team, league, division, when }),
    roleShift: () => ['SP', 'RP'].includes(q.from) && ['SP', 'RP'].includes(q.to) && q.from !== q.to && { from: q.from, to: q.to },
    dh: () => ['is', 'ever', 'primary', 'full', 'start'].includes(q.mode) && { mode: q.mode, team, league, division, when },
    positions: () => Array.isArray(q.positions) && q.positions.length >= 2 && q.positions.length <= 3 && q.positions.every((p) => POSITIONS.includes(p)) && { positions: q.positions },
    teamOrder: () => team && teamOf(q.other) && team !== teamOf(q.other) && ['before', 'after'].includes(q.when2) && { team, other: teamOf(q.other), when2: q.when2 },
    teams: () => clubs(q.teams) && modes && { teams: clubs(q.teams), mode: q.mode, when },
    postseasonTeams: () => clubs(q.teams) && ['any', 'WS'].includes(q.series) && modes && q.mode !== 'one' && { teams: clubs(q.teams), series: q.series, mode: q.mode, when },
    teamYear: () => catalog.hasTeamYears && ['post', 'div', 'pennant', 'wsp', 'ws'].includes(q.did) && { did: q.did, team, when },
    teamSeasons: () => cmp && (team || ['gte', 'gt'].includes(q.op)) && { team, op: q.op, n: q.n, when },
    returned: () => (q.traded !== true || catalog.hasMoves) && { team, traded: q.traded === true },
    move: () => catalog.hasMoves && MOVES.includes(q.kind) && cmp && (team ? ['to', 'from'].includes(q.dir) : q.dir === undefined && q.from === undefined) && (q.from === undefined || teamOf(q.from))
      && ['round', 'pick'].every((k) => q[k] === undefined || (q.kind === 'draft' && Number.isInteger(q[k]) && q[k] >= 1 && q[k] <= 100)) && { kind: q.kind, dir: q.dir, team, from: teamOf(q.from), round: q.round, pick: q.pick, op: q.op, n: q.n, when },
    places: () => list(q.places, placeOf) && { places: list(q.places, placeOf) },
    placeCount: () => kind && cmp && { kind, op: q.op, n: q.n },
    mostPlace: () => league && { league, division, unit: unit ?? 'games' },
    share: () => (team || league) && ['gt', 'gte'].includes(q.op) && { op: q.op, team, league, division },
    topShare: () => kind && { kind },
    moreGames: () => side(q.a) && side(q.b) && { a: side(q.a), b: side(q.b), unit: unit ?? 'games' },
    debutMost: () => ({}), finishDebut: () => ({}),
    endTeam: () => (team || league) && ['debut', 'last'].includes(q.at) && (team ? { at: q.at, team } : { at: q.at, league, division }),
    awardBoth: () => award && { award }, awardRun: () => award && { award },
    awardTeams: () => award && cmp && { award, op: q.op, n: q.n },
    awardDebut: () => award && typeof q.same === 'boolean' && { award, same: q.same },
    sameSeason: () => list(q.all, cond) && (q.lacks === undefined || list(q.lacks, (a) => (Object.hasOwn(AWARDS, a) ? a : null))) && { all: list(q.all, cond), lacks: q.lacks, when },
    compare: () => ['a', 'b'].every((k) => Object.hasOwn(STATS, q[k]) && !STATS[q[k]].rate && catalog.hasStat(q[k])) && ['season', 'career'].includes(q.scope) && { a: q.a, op: 'gt', b: q.b, scope: q.scope },
    led: () => Object.hasOwn(STATS, q.stat) && catalog.hasLed(q.stat) && cmp && !division && { stat: q.stat, league, op: q.op, n: q.n, when },
    feat: () => ['PG', 'NOH', 'CYC', 'HR4', 'TCB', 'TCP'].includes(q.feat) && catalog.hasFeat(q.feat) && cmp && { feat: q.feat, op: q.op, n: q.n, when },
    age: () => ['debut', 'last'].includes(q.at) && cmp && { at: q.at, op: q.op, n: q.n },
    decadeCount: () => cmp && { op: q.op, n: q.n },
    postPitch: () => ['any', 'WS'].includes(q.series) && { series: q.series },
    wsHR: () => cmp && { op: q.op, n: q.n },
    team: () => team && { team, current: q.current === true, only: q.only === true, when },
    teamCount: () => cmp && { op: q.op, n: q.n },
    mostTeam: () => team && { team, unit: unit === 'seasons' ? unit : undefined, when },
    league: () => league && { league, division, current: q.current === true, only: q.only === true, when },
    position: () => POSITIONS.includes(q.pos) && ['is', 'ever', 'primary'].includes(q.mode) && (!(team || when) || (catalog.hasPositionsBySeason && !['P', 'DH'].includes(q.pos))) && { pos: q.pos, mode: q.mode, team, when },
    role: () => ['pitcher', 'hitter', 'twoWay'].includes(q.role) && { role: q.role },
    bats: () => ['L', 'R', 'S'].includes(q.hand) && { hand: q.hand },
    throws: () => ['L', 'R'].includes(q.hand) && { hand: q.hand },
    award: () => Object.hasOwn(AWARDS, q.award) && cmp && !(team && league) && { award: q.award, op: q.op, n: q.n, when, team, league, division },
    postseason: () => ['any', 'WS'].includes(q.series) && { series: q.series, team, when },
    postseasonHR: () => cmp && { op: q.op, n: q.n, when },
    stat: () => Object.hasOwn(STATS, q.stat) && catalog.hasStat(q.stat) && cmp && ['season', 'career'].includes(q.scope) && { stat: q.stat, op: q.op, n: q.n, scope: q.scope, when, team },
    combo: () => int(q.hr) && int(q.sb) && { hr: q.hr, sb: q.sb, when },
    played: () => when && { when }, debut: () => when && { when }, lastYear: () => when && { when },
    active: () => typeof q.value === 'boolean' && { value: q.value }, rostered: () => typeof q.value === 'boolean' && { value: q.value },
    seasons: () => cmp && { op: q.op, n: q.n },
    country: () => PLACES.has(q.country) && { country: q.country, not: q.not === true },
  };
  const ok = Object.hasOwn(shapes, q.type) && shapes[q.type]();
  if (!ok) return null;
  if (['active', 'rostered'].includes(q.type)) return { type: q.type, value: q.value };
  return yes({ type: q.type, ...ok }).query;
}
