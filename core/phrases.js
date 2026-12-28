// Whole-sentence patterns that the word-by-word reader can't handle: two teams, "only", "more than half", same-season
// achievements, comparisons and rare feats. Each pattern has to account for every word, or it doesn't match.
// `b` is the normalised question without "did he" at the front.
const SAME = '(?:the same|a|one|a single|that same|that|any) (?:season|year)';
const CONSEC = '(?:consecutive|back to back|straight|successive)';
const TEAMISH = '(?:teams?|clubs?|franchises?|organizations?)';
const DEBUT = `(?:his )?(?:debut|original|first) ${TEAMISH}|the ${TEAMISH} (?:that )?he (?:debuted|started|broke in|began) (?:with|for)`;
const PLAYED = '(?:play|played|appear|appeared|spend|spent|have|had)';

export function phrase(b, h) {
  const { catalog, yes, no, sub, takePlace, takeWhen, takeCount, statOf, awardOf, leftover } = h;
  b = b.replace(/\b(ever|actually|also|both of|games of his career)\b/g, (x) => (x === 'games of his career' ? 'career games' : ' ')).replace(/\s+/g, ' ').trim();
  let m;
  const place = (t) => { const v = takePlace(t); return v && !leftover(v.rest) ? { league: v.league, ...(v.division ? { division: v.division } : {}) } : null; };
  const team = (t) => { const v = catalog.findTeam(` ${t} `); if (!v) return null; const x = ` ${t} `; return leftover(x.slice(0, v.index) + ' ' + x.slice(v.index + v.span.length)) || (v.kind === 'city' && /florida|texas/.test(v.key)) ? null : { team: catalog.canonicalTeam(v.key) }; };
  const where = (t) => place(t) ?? team(t);

  // ---- same season: "20 wins and 200 strikeouts in the same season", "50 home runs in a season without winning MVP" ----
  if ((m = b.match(new RegExp(`^(.+?)(?: in ${SAME})? without (?:winning |getting |being named )?(?:an? |the )?(.+?)(?: (?:in )?(?:that|the same|that same) (?:year|season))?$`)))) {
    const c = cond(m[1]); const a = awardOf(m[2]);
    if (c?.error) return c.error;
    if (c && !c.award && a && !leftover(a.rest.replace(/\b(awards?)\b/g, ' ')) && !['HOF', 'ANY', 'WS'].includes(a.code)) return yes({ type: 'sameSeason', all: [c], lacks: [a.code] });
  }
  if ((m = b.match(new RegExp(`^(.+ and .+?) in ${SAME}$`))) || (m = b.match(new RegExp(`^(.+ and .+?) that (?:year|season)$`)))) {
    const parts = m[1].replace(new RegExp(` in ${SAME}`, 'g'), '').split(' and ').map((p, i) => cond(i && /^(?:\d|an? |at least|at most|exactly|fewer|more than|over)/.test(p) ? `have ${p}` : p));
    const bad = parts.find((c) => c?.error); if (bad) return bad.error;
    if (parts.length <= 3 && parts.every(Boolean)) return yes({ type: 'sameSeason', all: order(parts) });
  }
  function cond(t) {
    const a = awardOf(t);
    if (a && !leftover(a.rest.replace(/\b(win|won|be|named|awards?|get|got|the|an?)\b/g, ' ')) && !['HOF', 'ANY'].includes(a.code)) return { award: a.code };
    const r = sub(`did he ${t} in a season`);
    if (!r.ok) return r.code === 'no_field' ? { error: r } : null;
    return r.query.type === 'stat' && r.query.scope === 'season' && !r.query.team && !r.query.when ? { stat: r.query.stat, op: r.query.op, n: r.query.n } : null;
  }

  // ---- awards across teams, leagues and seasons ----
  const AWARDISH = '(?:win |won |be |was |been |have |had |get |got |make |made |named |receive |received )?';
  const code = (t) => { t = t.replace(/^(?:the |an? )/, ''); if (/^(?:the )?(?:same )?(?:major )?awards?$/.test(t)) return 'ANY'; const a = awardOf(t.replace(/\b(winners?|titles?|awards?|selections?|teams?|trophy|trophies)\b/g, ' ')); return a && !leftover(a.rest) && a.code !== 'HOF' ? a.code : null; };
  if ((m = b.match(new RegExp(`^${AWARDISH}(.+?) (?:in|for) (?:both leagues|each league|(?:both )?the (?:american league|al) and (?:the )?(?:national league|nl))$`))) && code(m[1])) return yes({ type: 'awardBoth', award: code(m[1]) });
  if ((m = b.match(new RegExp(`^${AWARDISH}(.+?)(?: in)? (?:${CONSEC} (?:seasons|years)|2 (?:years|seasons) in a row|2 straight (?:years|seasons))$`)) ?? b.match(new RegExp(`^${AWARDISH}(?:2 )?${CONSEC} (.+)$`))) && code(m[1])) return yes({ type: 'awardRun', award: code(m[1]) });
  if ((m = b.match(new RegExp(`^${AWARDISH}(.+?) (?:with|for|on) (.+) ${TEAMISH}$`)))) {
    const n = count(m[2].replace(/\bdifferent\b/g, ' ').trim() || 'multiple');
    if (n && code(m[1]) && !(n.op === 'gte' && n.n <= 1)) return yes({ type: 'awardTeams', award: code(m[1]), ...n });
  }
  if ((m = b.match(new RegExp(`^${AWARDISH}(.+?) (?:with|for) (?:${DEBUT})$`))) && code(m[1])) return yes({ type: 'awardDebut', award: code(m[1]), same: true });
  if ((m = b.match(new RegExp(`^${AWARDISH}(.+?) (?:with|for) (?:a different ${TEAMISH} (?:than|from)|another ${TEAMISH} than|a ${TEAMISH} other than) (?:(?:the )?(?:one|1|${TEAMISH}) (?:that )?he (?:debuted|started|broke in|began) (?:with|for)|${DEBUT})$`))) && code(m[1])) return yes({ type: 'awardDebut', award: code(m[1]), same: false });

  // ---- debut team ----
  if (new RegExp(`^(?:${PLAYED} (?:the most|most of his|the majority of his|most) (?:career )?games (?:with|for) (?:${DEBUT})|(?:${DEBUT}) (?:the )?(?:same )?(?:${TEAMISH} |one )?(?:that )?(?:he )?(?:played )?(?:the most|most of his) (?:career )?games (?:with|for)|(?:${DEBUT}) (?:the )?(?:${TEAMISH} |one )?(?:with which )?he played the most (?:games )?(?:with|for))$`).test(b)) return yes({ type: 'debutMost' });
  if (new RegExp(`^(?:finish|finished|end|ended|retire|retired)(?: his career| up| playing)? (?:with|for|on|as a member of) (?:the same ${TEAMISH} he (?:started|debuted|began)(?: his career)? (?:with|for)|${DEBUT})$`).test(b)) return yes({ type: 'finishDebut' });

  if ((m = b.match(/^(debut|debuted|start|started|begin|began|break in|broke in|finish|finished|end|ended|retire|retired)(?: his career| playing| up)? (?:with|for|on|as an?|as a member of) (.+)$/))) { const t = team(m[2]); if (t) return yes({ type: 'endTeam', at: /^(?:fin|end|ret)/.test(m[1]) ? 'last' : 'debut', ...t }); }
  if ((m = b.match(new RegExp(`^(his )?(first|debut|last|final) ${TEAMISH} (.+)$`)))) { const t = team(m[3]); if (t) return yes({ type: 'endTeam', at: /first|debut/.test(m[2]) ? 'debut' : 'last', ...t }); }

  if ((m = b.match(/^(debut|debuted|start|started|begin|began|break in|broke in|finish|finished|end|ended|retire|retired)(?: his career| playing| up)? (?:in|with|for|on) (.+)$/))) { const p = place(m[2]); if (p) return yes({ type: 'endTeam', at: /^(?:fin|end|ret)/.test(m[1]) ? 'last' : 'debut', ...p }); }

  // ---- more than half, most, and one place against another ----
  const HALF = '(?:(more than|over|at least) (?:half|50 percent)(?: of)?|(?:a |the )?(majority)(?: of)?|(?:a|an absolute) (majority))';
  if ((m = b.match(new RegExp(`^${PLAYED} ${HALF}(?: his)?(?: career| mlb| major league)?(?: games| career| time)? (?:in|for|with|on|as an?) (.+)$`)))) {
    const op = m[1] === 'at least' ? 'gte' : 'gt'; const kind = m[4].match(/^(?:the same|one|1|a single) (league|division)$/);
    if (kind) return yes({ type: 'topShare', kind: kind[1] });
    const p = where(m[4]); if (p) return yes({ type: 'share', op, ...p });
  }
  if ((m = b.match(new RegExp(`^${PLAYED} (?:most|the bulk) of his (?:career|games|time)(?: games)? in (?:the same|one|1|a single) (league|division)$`)))) return yes({ type: 'topShare', kind: m[1] });
  const primary = b.match(new RegExp(`^${PLAYED} (?:most|the bulk) of his (?:career )?(career|games|time|seasons|years) in (.+)$`)) ?? b.match(new RegExp(`^${PLAYED} (?:primarily|mainly|mostly) in ()(.+)$`)) ?? b.match(new RegExp(`^(?:primarily|mainly|mostly) ${PLAYED} in ()(.+)$`)) ?? b.match(new RegExp(`^${PLAYED} (?:the )?most (games|seasons|years) in (.+)$`)) ?? b.match(/^(?:primarily|mainly|mostly) an?()(?: )(.+?)(?: player)?$/);
  if (primary) { const p = place(primary[2]); if (p) return yes({ type: 'mostPlace', ...p, unit: /seasons|years/.test(primary[1]) ? 'seasons' : 'games' }); }
  if ((m = b.match(new RegExp(`^${PLAYED} (?:the most|most of his|most) (?:seasons|years) (?:for|with|on|as an?) (.+)$`)) ?? b.match(new RegExp(`^${PLAYED} more (?:seasons|years) (?:for|with|on) (.+) than (?:for |with |on )?(?:any|every)(?: other)?(?: ${TEAMISH}| one)?$`)))) { const t = team(m[1]); if (t) return yes({ type: 'mostTeam', ...t, unit: 'seasons' }); }
  if ((m = b.match(new RegExp(`^${PLAYED} more (?:career )?(games |seasons |years |time )?(?:in |for |with )(.+) than (?:in |for |with )?(.+)$`)))) {
    const [x, y] = [where(m[2]), where(m[3])]; if (x && y && !/^(any|every)\b/.test(m[3])) return yes({ type: 'moreGames', a: x, b: y, unit: /seasons|years/.test(m[1] ?? '') ? 'seasons' : 'games' });
  }

  // ---- both, and counts of leagues or divisions ----
  if (new RegExp(`^(?:${PLAYED} )?(?:in )?(?:both leagues|each league)$`).test(b)) return yes({ type: 'places', places: [{ league: 'AL' }, { league: 'NL' }] });
  if (/^(?:switch|switched|change|changed) leagues(?: (?:during|in) his career)?$/.test(b)) return yes({ type: 'placeCount', kind: 'league', op: 'gte', n: 2 });
  if (/^(?:switch|switched|change|changed) (?:teams|clubs)(?: (?:during|in) his career)?$/.test(b)) return yes({ type: 'teamCount', op: 'gte', n: 2 });
  if ((m = b.match(new RegExp(`^(?:${PLAYED} )?(?:for |in |with )?(?:both )?(.+) and (?:for |in |with )?(.+)$`)))) {
    const names = [...m[1].split(/ and (?:for |in |with )?/), m[2]].map((t) => t.replace(/^both /, ''));
    const tail = names[0].match(/^(?:the )?(american|al|national|nl)$/) && names[1].match(/^(?:the )?(american|national|al|nl) leagues?$/) ? ['al', 'nl'] : null;
    const list = (tail ?? names).map(where);
    if (list.length <= 3 && list.every((x) => x?.team)) return new Set(list.map((x) => x.team)).size < 2 ? null : yes({ type: 'teams', teams: list.map((x) => x.team).sort() });
    if (list.length <= 3 && list.every((x) => x?.league)) return yes({ type: 'places', places: list.sort((a, c) => JSON.stringify(a).localeCompare(JSON.stringify(c))) });
  }
  if ((m = b.match(new RegExp(`^(?:only |exclusively |solely )?(?:${PLAYED} )?(?:his )?(?:entire |whole )?(?:mlb |major league )?(?:career )?(?:only |exclusively |solely )?(?:in |for )?(.+?) (leagues?|divisions?)(?: (?:in|for|during) his (?:entire |whole )?career)?$`)))) {
    const kind = m[2].replace(/s$/, ''); const one = /^(?:only |just |the same |a single |exactly )*(?:1|same|the same|a single|single)$/.test(m[1].trim());
    const n = one ? { op: 'eq', n: 1 } : count(m[1].replace(/\bdifferent\b/g, ' ').trim());
    if (n) return yes({ type: 'placeCount', kind, ...n });
  }

  // ---- ages and decades ----
  if ((m = b.match(/^(?:debut|debuted|start|started|begin|began|break in|play|played|reach the majors)(?: his career| playing)? (before|after) (?:turning |(?:the )?age (?:of )?|his )?(\d\d)(?:th birthday)?(?: years old)?$/)) && +m[2] >= 14 && +m[2] <= 65) {
    const debut = !/^play/.test(b); if (!debut && m[1] === 'before') return yes({ type: 'age', at: 'debut', op: 'lt', n: +m[2] });
    return yes({ type: 'age', at: debut ? 'debut' : 'last', op: m[1] === 'before' ? 'lt' : 'gte', n: +m[2] });
  }
  if ((m = b.match(/^(?:debut|debuted)(?: at)?(?: age)?(?: of)? (\d\d)$/)) && +m[1] >= 14 && +m[1] <= 65) return yes({ type: 'age', at: 'debut', op: 'eq', n: +m[1] });
  if (/^(?:debut|debuted|start|started)(?: his career)? as a teenager$/.test(b)) return yes({ type: 'age', at: 'debut', op: 'lt', n: 20 });
  if ((m = b.match(/^(?:play|played)(?: (?:a game|games|baseball))? (?:past|at|until|till)(?: the)?(?: age)?(?: of)? (?:he was )?(\d\d)(?: years old)?$/)) && +m[1] >= 14 && +m[1] <= 65) return yes({ type: 'age', at: 'last', op: 'gte', n: +m[1] });
  if ((m = b.match(/^(?:play|played) (?:in|into) his (?:19)?(\d0)s$/)) && ['40', '50'].includes(m[1])) return yes({ type: 'age', at: 'last', op: 'gte', n: +m[1] });
  if ((m = b.match(/^(?:play|played|appear|appeared)? ?(?:in|across|over)? ?(.+?) (?:different |separate )?decades$/))) { const n = count(m[1]); if (n) return yes({ type: 'decadeCount', ...n }); }

  // ---- one statistic against another ----
  if (/^(?:have|had|finish with) a winning (?:career )?record(?: in his career)?$/.test(b)) return stats('W', 'L', 'career');
  if (/^(?:win|won) more games than he lost(?: in his career)?$/.test(b)) return stats('W', 'L', 'career');
  if ((m = b.match(new RegExp(`^(?:have |had |hit |record |recorded |finish with )?more (?:career )?(.+?) than (?:he (?:had|hit) )?(?:career )?(.+?)( in (?:a|one|any|a single|the same) (?:season|year)| (?:in|for|over|during) his (?:entire |whole )?career)?$`)))) {
    const [x, y] = [statOf(m[1]), statOf(m[2])]; if (x && y && x !== y) return stats(x, y, /season|year/.test(m[3] ?? '') ? 'season' : 'career');
  }
  function stats(x, y, scope) {
    for (const k of [x, y]) if (!catalog.hasStat(k)) return no('no_field', `This dataset doesn't include one of those statistics, so they can't be compared. No turn used.`);
    return yes({ type: 'compare', a: x, op: 'gt', b: y, scope });
  }

  // ---- league leaders ----
  const wh = takeWhen(b); const inYears = wh.error ? { when: null, rest: b } : wh; const c = takeCount(inYears.rest);
  const extra = { op: c.op ?? 'gte', n: c.n ?? 1, when: inYears.when };
  const lead = c.rest.match(/^(?:lead|led|leading) (?:his |the )?(league|american league|al|national league|nl|majors|major leagues|mlb) in (.+)$/) ?? c.rest.match(/^(?:be |was )?(?:a |an |the |his )?(league|al|nl) leader in (.+)$/);
  if (lead) {
    if (/major|mlb/.test(lead[1])) return no('no_field', 'League leaders are recorded by league, not for all of the majors. Ask "Did he lead his league in home runs?" No turn used.');
    return led(statOf(lead[2]), { al: 'AL', nl: 'NL', 'american league': 'AL', 'national league': 'NL' }[lead[1]]);
  }
  if ((m = c.rest.match(/^(?:win|won|have|had|earn|earned|get|got)? ?(?:an? |the |any )?(batting|home run|homer|stolen base|strikeout) (?:titles?|crowns?|champions?|championships?|kings?)(?: in (?:the )?(american league|al|national league|nl))?$/))) return led({ batting: 'AVG', 'home run': 'HR', homer: 'HR', 'stolen base': 'SB', strikeout: 'SO' }[m[1]], { al: 'AL', nl: 'NL', 'american league': 'AL', 'national league': 'NL' }[m[2]]);
  function led(stat, league) {
    if (!stat) return null;
    if (!catalog.hasLed(stat)) return no('no_field', `This dataset doesn't list league leaders in that. No turn used.${catalog.hasLed('HR') ? ' Home runs, stolen bases and strikeouts are covered.' : ''}`);
    return yes({ type: 'led', stat, league, ...extra });
  }

  // ---- rare feats ----
  const V = '(?:throw |threw |thrown |pitch |pitched |have |had |record |recorded |hit |win |won |earn |earned |achieve |complete |completed )?(?:for )?(?:an? |the |any )?';
  const f = [['PG', new RegExp(`^${V}perfect games?$`)], ['NOH', new RegExp(`^${V}no hitters?$`)], ['CYC', new RegExp(`^${V}(?:for the )?cycles?$`)], ['TCB', new RegExp(`^${V}(?:batting|hitting|hitters) triple crowns?$`)], ['TCP', new RegExp(`^${V}(?:pitching|pitchers) triple crowns?$`)]].find(([, re]) => re.test(c.rest));
  if (/^(?:hit |have |had )?(?:4 (?:home runs?|homers?|hrs?) in (?:a|one|1|a single|the same|any) game|an? 4 (?:home run|homer|hr) game|4 (?:home run|homer|hr) game)$/.test(inYears.rest.trim())) return feat('HR4', { op: 'gte', n: 1, when: inYears.when });
  if (f) return feat(f[0], extra);
  if (new RegExp(`^${V}triple crowns?$`).test(c.rest)) return no('ambiguous', 'Batting or pitching Triple Crown? No turn used.', ['Did he win a batting Triple Crown?', 'Did he win a pitching Triple Crown?']);
  function feat(k, e) {
    if (!catalog.hasFeat(k)) return no('no_field', "This dataset doesn't have a complete list of those, so it can't be answered. No turn used.");
    return yes({ type: 'feat', feat: k, ...e });
  }

  // ---- pitching and homering in October ----
  if ((m = b.match(/^(?:pitch|pitched|throw a pitch) (?:in )?(?:an? |the |any )?(world series|postseason|post season|playoffs?)(?: games?)?$/))) return yes({ type: 'postPitch', series: m[1] === 'world series' ? 'WS' : 'any' });
  if ((m = c.rest.match(/^(?:hit |have |had )?(?:an? )?(?:(?:home runs?|homers?|hrs?) in (?:an? |the )?world series(?: games?)?|world series (?:home runs?|homers?|hrs?)|homer in (?:an? |the )?world series|homered in (?:an? |the )?world series)$/))) {
    if (inYears.when) return no('no_field', 'World Series home runs are a career total here. Leave out the year. No turn used.');
    return yes({ type: 'wsHR', op: extra.op, n: extra.n });
  }
  return null;

  function count(t) {
    if (/^(?:multiple|several|more than 1)$/.test(t)) return { op: 'gte', n: 2 };
    const v = takeCount(t); if (v.n === undefined || leftover(v.rest) || !Number.isInteger(v.n)) return null;
    return { op: v.bare && v.n === 1 ? 'eq' : v.op, n: v.n };
  }
  function order(list) { return [...list].sort((x, y) => JSON.stringify(x).localeCompare(JSON.stringify(y))); }
}
