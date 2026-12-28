// Wording about clubs: several teams in one question, a club's playoff seasons, seasons with a club, and positions for one club or
// period. Works like phrases.js: a pattern has to account for every word, or it doesn't match.
const TEAMISH = '(?:teams?|clubs?|franchises?|organizations?)';
const PLAYED = '(?:play|played|appear|appeared|suit up|suited up)';
const PS = '(?:postseason|post season|playoffs?|playoff games?|world series|fall classic)';
const isWS = (t) => /world series|fall classic/.test(t);
const re = (s) => new RegExp(`^${s}$`);
const LIST_WORDS = /^(?:for|with|on|by|from|to|the|an?|any|either|both|all|all of|former|teams?|clubs?|franchises?)\s+/;

// Reads "the angels rangers or athletics". Commas are gone by now, so clubs may simply follow one another.
// Returns { teams, join: 'or' | 'and' | 'none' | 'mixed' } or null if any word is not part of the list.
export function teamList(text, catalog) {
  let s = `${text.trim()} `; const teams = []; const joins = new Set();
  while (s.trim()) {
    let m = s.match(/^(or|and|as well as|plus|and or)\s+/); if (m) { if (!teams.length) return null; joins.add(m[1] === 'or' ? 'or' : m[1] === 'and or' ? 'or' : 'and'); s = s.slice(m[0].length); continue; }
    m = s.match(LIST_WORDS); if (m && m[0].trim() !== s.trim()) { s = s.slice(m[0].length); continue; }
    if (teams.length && /^(teams?|clubs?|franchises?)\s*$/.test(s)) break;
    const t = catalog.teamAt(s.trim()); if (!t || (t.kind === 'city' && /florida|texas/.test(t.key))) return null;
    teams.push(catalog.canonicalTeam(t.key)); s = s.slice(t.text.length).trimStart(); if (s) s = `${s.trim()} `;
  }
  const uniq = [...new Set(teams)]; if (uniq.length !== teams.length || !uniq.length) return null;
  return { teams: uniq, join: joins.size > 1 ? 'mixed' : [...joins][0] ?? 'none' };
}

// Whole-question hints for things that can't be answered Yes or No.
export function countHint(r, catalog, no) {
  const how = /^how many (?:mlb |major league )?(?:seasons|years|games)\b/.test(r); const which = /^(?:which|what) (?:team|club|franchise)\b.*\bmost\b/.test(r);
  if (!how && !which) return null;
  const t = catalog.findTeam(r); const n = t && t.kind !== 'city' ? `the ${title(catalog.canonicalTeam(t.key))}` : null;
  if (which) return no('not_yes_no', 'Every question needs a Yes or No answer. Name a team, such as "Did he play more seasons for the Yankees than any other team?" No turn used.');
  return no('not_yes_no', 'Every question needs a Yes or No answer. Put a number in it. No turn used.', n ? [`Did he play at least 5 seasons for ${n}?`, `Did he play at least 10 seasons for ${n}?`] : ['Did he play at least 10 seasons?', 'Did he play at least 15 seasons?']);
}
const title = (s) => s.replace(/\b[a-z]/g, (c) => c.toUpperCase()).replace(/^St\b/, 'St.');

// "play for the Padres before joining the Rays", "a Cub prior to being a Met", "play for the Yankees and then the Dodgers".
const DEAL = /trade|dealt|sold|sign|release|claim|draft|acquire/;
const ORDER = new RegExp(`^(?:be |been )?(?:${PLAYED} |spend time |spent time |suit up |join |joined |leave |left |a member of |a part of |part of )*(.+?)(?: first| come| came| earlier| sooner)? (before|prior to|previous to|earlier than|sooner than|ahead of|and then|then|and later|and afterwards|after|later than|following) ((?:(?:he|him|his|ever|first|later|was|were|had|been|being|be|got|getting|going|go|went|moving|move|moved|over|on|joining|join|joined|playing|play|played|appearing|appeared|becoming|become|became|leaving|left|heading|time|stint|career|tenure|days|traded|dealt|sold|signing|signed|released|claimed|drafted|acquired|by|to|with|for|in|a member of|a player for|a part of|part of) )*)(.+)$`);

export function clubPhrase(raw, h) {
  const { catalog, yes, no, takeWhen, takeCount, leftover, posOf, lead } = h;
  const b = raw.replace(/\b(ever|actually|also)\b/g, ' ').replace(/\s+/g, ' ').trim();
  const w = takeWhen(b); if (w.error) return null;
  let x = w.rest.replace(/\s+/g, ' ').trim(); if (w.when) x = x.replace(/ (?:in|during|at|over|within|the)$/, '');
  const when = w.when; const one = (t) => { const l = teamList(t, catalog); return l?.teams.length === 1 ? l.teams[0] : null; }; const say = (v) => ({ ...v, explain: true });
  let m;

  // ---- "both of these teams" with no names ----
  if (re(`${PLAYED} (?:for|with|on) (?:all |both |either |any |each |every )(?:\\d+ )?(?:of )?(?:these|those|them|the)(?: (?:\\d+ )?${TEAMISH})?`).test(b)) return no('ambiguous', 'Each question is read on its own, so name the teams, such as "Did he play for both the Yankees and the Red Sox?" No turn used.');

  // ---- "the 1998 Yankees" ----
  if (!when && (m = b.match(re(`(?:be |been )?(?:${PLAYED} )?(?:a member of |a part of |part of )?(?:for |with |on )?the ((?:18|19|20)\\d\\d) (.+)`))) && one(m[2])) return yes({ type: 'team', team: one(m[2]), when: { from: +m[1], to: +m[1] } });

  // ---- one team before another ----
  if ((m = x.match(ORDER))) {
    const club = (t) => { const s = t.replace(/^(?:(?:for|with|on|in|to|the|a|an|former|member of|part of|player for|player on) )+/, ''); const l = one(s); if (l) return l; const f = catalog.findTeam(`a ${s}`); return f?.kind === 'singular' && f.span === `a ${s}` ? catalog.canonicalTeam(f.key) : null; };
    const list = (t) => teamList(t, catalog)?.teams.length > 1; const back = /^after|^later|^following/.test(m[2]); const a = club(m[1]); const other = club(m[4]);
    if (a && other) {
      if (a === other) return no('ambiguous', 'Those are the same team. Name two different teams. No turn used.');
      const q = yes({ type: 'teamOrder', team: a, other, when2: back ? 'after' : 'before' });
      if (when) return no('ambiguous', 'Ask about the order of two teams without years. No turn used.', [h.describe(q.query)]);
      return m[3] && DEAL.test(m[3]) ? no('ambiguous', 'How he changed teams is a separate question. Ask about the order only. No turn used.', [h.describe(q.query)]) : q;
    }
    if ((a || list(m[1])) && (other || list(m[4]))) return no('ambiguous', 'Compare two teams at a time, such as "Did he play for the Padres before the Rays?" No turn used.');
  }

  // ---- two or more teams ----
  if ((m = x.match(re(`(?:be |been )?(?:${PLAYED} )?(?:a member of |a part of )?(?:for |with |on )(.+)`)) ?? (lead ? null : x.match(/^(.+)$/)))) {
    let t = m[1]; let one1 = false; let anyOf = false; let all = false;
    if (/ (?:but )?not both$/.test(t)) { one1 = true; t = t.replace(/ (?:but )?not both$/, ''); }
    t = t.replace(/^(?:exactly|only|just) 1 of /, () => { one1 = true; return ''; }).replace(/^(?:at least |any )?1 of |^any of |^either of /, () => { anyOf = true; return ''; }).replace(/^either /, () => { anyOf = true; return ''; }).replace(/^(?:both|all \d+ of|all of|each of|every one of) (?:of )?/, () => { all = true; return ''; });
    const l = teamList(t, catalog);
    if (l && l.teams.length >= 2) {
      if (l.teams.length > 8) return no('ambiguous', 'Name eight teams or fewer. No turn used.');
      if (l.join === 'mixed') return no('ambiguous', 'That mixes "and" with "or". Use one of them. No turn used.');
      const q = (mode) => yes({ type: 'teams', teams: [...l.teams].sort(), mode: mode === 'all' ? undefined : mode, when });
      if (one1) return q('one');
      if (all) return l.join === 'or' ? null : q('all');
      if (anyOf || l.join === 'or') return q('any');
      if (l.join === 'and') return l.teams.length === 2 ? q('all') : say(q('all'));
      return no('ambiguous', 'Any of those teams, or all of them? No turn used.', [h.describe(q('any').query), h.describe(q('all').query)]);
    }
  }

  // ---- appearing in the postseason with a club ----
  const series = (t) => (isWS(t) ? 'WS' : 'any');
  if ((m = x.match(re(`(?:play|played|appear|appeared|participate|participated|compete|competed|make an appearance|see action)(?: in)? (?:the |an? |any )?(${PS})(?: games?)? (?:with|for|as a member of|on) (.+)`)) ?? swap(x.match(re(`(?:play|played|appear|appeared) (?:for|with) (.+?) (?:in|during) (?:the |an? |any )?(${PS})(?: games?)?`))))) {
    const all = /^both /.test(m[2]); const l = teamList(m[2], catalog);
    if (l?.teams.length === 1) return yes({ type: 'postseason', series: series(m[1]), team: l.teams[0], when });
    if (l && l.teams.length <= 8) {
      if (l.join === 'mixed' || (l.join === 'none' && !all)) return no('ambiguous', 'Join the teams with "and" or "or". No turn used.');
      return yes({ type: 'postseasonTeams', series: series(m[1]), teams: [...l.teams].sort(), mode: l.join === 'or' ? 'any' : undefined, when });
    }
  }
  if ((m = x.match(re(`(?:make|made|reach|reached|go to|went to|get to|got to) (?:the |an? )?(${PS}) (?:with|for) (.+)`))) && one(m[2])) {
    const team = one(m[2]); return no('ambiguous', 'Do you mean he played in a postseason game for them, or that he was on the team that season? No turn used.', [h.describe({ type: 'postseason', series: series(m[1]), team, when }), h.describe({ type: 'teamYear', did: isWS(m[1]) ? 'wsp' : 'post', team, when })]);
  }

  // ---- being on a club in a season it did something ----
  const OUT = [
    ['ws', `(?:win|won|winning|wins) (?:the |a |its |their )?(?:world series|championship|world championship|title|world series title|it all)|(?:be |were |was )?(?:the )?world (?:series )?champions?`],
    ['div', '(?:win|won|winning|wins|take|took) (?:the |a |its |their )?(?:division|division title|division crown|(?:al|nl) (?:east|central|west))|finish(?:ed)? first in (?:the |its |their )?division'],
    ['pennant', '(?:win|won|winning|wins|take|took) (?:the |a |its |their )?(?:(?:american league|national league|al|nl|league) )?(?:pennant|league title|league championship)'],
    ['wsp', '(?:make|made|reach|reached|go to|went to|play in|played in|get to|got to|appear in|appeared in) (?:the |a )?world series'],
    ['post', '(?:make|made|reach|reached|qualify for|qualified for|go to|went to|play in|played in|be in|were in|was in|get to|got to|appear in|appeared in) (?:the )?(?:playoffs?|postseason|post season)'],
  ];
  const ON = `(?:be |been )?(?:${PLAYED} |spend time |spent time )?(?:a member of |a part of |part of |on |for |with )`;
  const ADJ = { 'playoff|postseason|post season': 'post', 'division winning|division champion(?:ship)?': 'div', 'pennant winning': 'pennant', 'championship|champion|title winning|world series winning|world series champion(?:ship)?|world champion(?:ship)?': 'ws' };
  if (catalog.hasTeamYears) {
    for (const [k, did] of Object.entries(ADJ)) if (re(`${ON}(?:an? |any )(?:${k}) (?:team|club|roster)`).test(x)) return say(yes({ type: 'teamYear', did, when }));
    if ((m = x.match(re(`${ON}(?:an? |the )(division winner|pennant winner|world series (?:winner|champion|championship team))`)))) return say(yes({ type: 'teamYear', did: /^div/.test(m[1]) ? 'div' : /^pen/.test(m[1]) ? 'pennant' : 'ws', when }));
    if ((m = x.match(/^(?:win|won) (?:the |an? )?(division(?: title| crown)?|(?:league )?pennant)(?: (?:with|for) (.+))?$/)) && (!m[2] || one(m[2]))) return say(yes({ type: 'teamYear', did: /^div/.test(m[1]) ? 'div' : 'pennant', team: m[2] ? one(m[2]) : undefined, when }));
    for (const [did, out] of OUT) {
      m = x.match(re(`${ON}(.+?)(?: roster)?(?: in| during| for)?(?: the| an?| any)?(?: same)?(?: seasons?| years?)?(?: when| that| which| where| in which)?(?: they| the team| it| the club)?(?: ever)? (?:${out})(?: that (?:season|year))?`));
      if (!m) continue;
      const generic = re(`(?:the |an? |his |any )?(?:${TEAMISH}|roster)`).test(m[1]) || /^(?:the|a|an|his|any)$/.test(m[1]); const team = generic ? undefined : one(m[1]);
      if (generic || team) return say(yes({ type: 'teamYear', did, team, when }));
    }
  }

  // ---- seasons with a club ----
  const c = takeCount(x);
  if (c.n !== undefined && Number.isInteger(c.n) && /\b(?:seasons?|years?)\b/.test(c.rest) && !/\b(?:contract|roster|home|hit|won|win|different)\b/.test(c.rest)) {
    const y = c.rest.replace(/\s+/g, ' ').trim(); const CAL = '(?:full |total |mlb |major league |big league |regular )*(?:seasons?|years?)(?: of his career)?'; const DO = '(?:play|played|spend|spent|appear|appeared|last|lasted|stay|stayed|be|been)';
    m = y.match(re(`(?:${DO} )?(?:in |for |parts of |a total of )*${CAL}(?: playing)? (?:for|with|on|as a member of) (.+)`)) ?? y.match(re(`(?:${DO} )?(?:for|with|on) (.+?)(?: for| in| over| during)?(?: a total of| parts of)? ${CAL}`));
    if (m) {
      const any = re(`(?:the |an? |any )?(?:same |single |1 )?(?:particular )?${TEAMISH}`).test(m[1].trim()); const team = any ? undefined : one(m[1]); const op = c.bare ? (c.n === 1 ? 'eq' : 'gte') : c.op;
      if (any && !['gte', 'gt'].includes(op)) return no('ambiguous', 'For any one team, ask with "at least", such as "Did he play at least 10 seasons for one team?" No turn used.');
      if (any || team) { const v = yes({ type: 'teamSeasons', team, op, n: c.n, when }); return c.bare ? say(v) : v; }
    }
  }
  if (re(`(?:under contract|on the 40 man roster) .+`).test(x)) return no('no_field', 'Seasons are counted from games played, not contracts. Ask "Did he play at least 5 seasons for the Yankees?" No turn used.');

  // ---- leaving a club and coming back ----
  if ((m = x.match(re(`(?:return|returned|go back|went back|come back|came back|rejoin|rejoined) ?(?:to )?(?:play for )?(.+?)`))) && !/\btrade/.test(x)) {
    const any = re(`(?:the |an? |his )?(?:former |old |original |previous )?${TEAMISH}(?: he (?:had )?(?:left|played for)(?: before)?)?`).test(m[1]); const team = any ? undefined : one(m[1]);
    if (any || team) return say(yes({ type: 'returned', team }));
  }

  // ---- a position for one club or period ----
  const t = catalog.findTeam(` ${x} `);
  if (t && t.kind === 'city' && /florida|texas/.test(t.key)) return null;
  if (t || when) {
    let r = ` ${x} `; if (t) r = r.slice(0, t.index) + ' ' + r.slice(t.index + t.span.length);
    r = r.replace(/\s+/g, ' ').trim(); if (t) r = r.replace(/ (?:for|with|on|as|as an?|for the|with the|while (?:with|on|playing for)(?: the)?)(?= |$)(?: the| an?)*$/, '');
    const primary = /\b(primarily|primary|mainly|mostly|main|regular|everyday|usually)\b/.test(r); r = r.replace(/\b(primarily|primary|mainly|mostly|main|regular|everyday|usually|any|games?|innings?)\b/g, ' ').replace(/\s+/g, ' ').trim();
    if (/\b(start|started|starting|starter)\b/.test(r)) return null;
    r = r.replace(/^(?:be |been |play |played |appear |appeared |see time )(?:at |as |in )?/, '').replace(/^(?:an?|the|at|in|as) /, '');
    const pos = posOf(r);
    if (pos && !['P', 'DH'].includes(pos)) {
      if (!catalog.hasPositionsBySeason) return no('no_field', 'Positions are not split by year or team in this data. Ask about his career. No turn used.');
      const verb = !/^(is|was)$/.test(lead ?? '') || /\bever\b/.test(raw); return yes({ type: 'position', pos, mode: primary ? 'primary' : verb || GROUP.has(pos) ? 'ever' : 'is', team: t ? catalog.canonicalTeam(t.key) : undefined, when });
    }
  }
  return null;
  function swap(v) { return v && [v[0], v[2], v[1]]; }
}
// Groups that mean "at any of these positions", however the question is put.
export const GROUP = new Set(['LSI', 'RSI', 'UTM']);
