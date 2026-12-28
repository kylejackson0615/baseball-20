// Wording for pitching roles (starter, reliever), the designated hitter and pairs of positions.
// Works like phrases.js: a pattern has to account for every word, or it doesn't match.
const SP = '(?:starting pitchers?|starters?|pitching starters?|sp)';
const RP = '(?:relief pitchers?|relievers?|relief men|relief man|bullpen (?:pitchers?|arms?|guys?|man)|rp)';
const DH = '(?:designated hitters?|designated hitting|dhs?)';
const MAIN = '(?:primarily|primary|mainly|mostly|usually|generally|main|career|predominantly|chiefly)';
const ONLY = '(?:only|just|exclusively|strictly|solely|purely)';
const FULL = '(?:full time|everyday|every day|regular)';
const MOST = '(?:most|the majority|a majority|the bulk|more than half) of his (?:career |mlb |pitching )*(?:career|games|time|appearances)?';
const SPEND = '(?:spend|spent|play|played|pitch|pitched|have|had)';
const re = (s) => new RegExp(`^${s}$`);

export function rolePhrase(raw, h) {
  const { catalog, yes, no, takePlace, takeWhen, takeCount, leftover, posOf, lead } = h;
  const ever = /\bever\b/.test(raw);
  let b = raw.replace(/\b(ever|actually|also|once)\b/g, ' ').replace(/\s+/g, ' ').trim();
  if (!/\b(start|starts|started|starters?|starting|sp|rp|relief|relievers?|relieve|relieved|relieving|bullpen|rotation|closers?|closing|dhs?|designated|base|baseman|1b|2b|3b|shortstop|short stop|outfield\w*|infield\w*|catcher|field\w*|pitchers?|both)\b/.test(b)) return null;
  // "Did he do both?" has nothing to refer back to, because each question is read on its own.
  if (/^(?:do|did|play|been|be) both(?: roles| jobs)?$/.test(b)) return no('ambiguous', 'Both of what? Each question is read on its own. Try "Was he both a starter and a reliever?" No turn used.', ['Did he pitch both as a starter and a reliever?', 'Did he play in both the American League and the National League?']);

  // Years, a team or a league narrow any of these.
  const w = takeWhen(b); if (w.error) return null;
  let x = ` ${w.rest} `; const scope = { when: w.when };
  const t = catalog.findTeam(x);
  if (t && !(t.kind === 'city' && /florida|texas/.test(t.key))) { scope.team = catalog.canonicalTeam(t.key); x = x.slice(0, t.index) + ' ' + x.slice(t.index + t.span.length); }
  const pl = takePlace(x); if (pl) { scope.league = pl.league; scope.division = pl.division; x = pl.rest; }
  x = x.replace(/\s+/g, ' ').trim(); while (/ (?:for|with|on|in|at|the|a|an|as|during|while|playing)$/.test(x) && (t || pl || w.when)) x = x.replace(/ \w+$/, '');
  const scoped = !!(scope.team || scope.league || scope.when);
  const q = (type, o) => { const v = yes({ type, ...o, ...scope }); return v; };
  // The plain question is shown when the wording is looser than what is checked.
  const say = (v) => ({ ...v, explain: true });
  const asIs = /^(is|was)$/.test(lead ?? '') || !lead;

  const role = (word) => (re(SP).test(word) ? 'SP' : re(RP).test(word) ? 'RP' : null);
  let m;
  // ---- both roles, and moving between them ----
  const A = `(?:an? )?(${SP}|${RP})`;
  if (((m = x.match(re(`(?:be |been |pitch |pitched |work |worked |play |played |serve |served |used )?(?:both )?(?:as )?(?:both )?${A} and (?:as )?${A}`))) && role(m[1]) !== role(m[2]))
    || re('(?:both )?(?:start|started)(?: games)? and (?:relieve|relieved|pitch in relief|pitched in relief|come out of the bullpen|came out of the bullpen)(?: games)?').test(x)
    || re('(?:make|made|have|had) both (?:starts and relief appearances|relief appearances and starts)').test(x)
    || re('(?:both )?(?:relieve|relieved)(?: games)? and (?:start|started)(?: games)?').test(x)) return q('roleBoth', {});
  const toSP = `(?:(?:being )?(?:an? )?${SP}|starting(?: pitching| pitcher| games)?|(?:the )?(?:starting )?rotation)`; const toRP = `(?:(?:being )?(?:an? )?${RP}|relieving(?: games)?|relief(?: pitching| work)?|pitching in relief|(?:the )?bullpen|(?:being )?(?:an? )?closer|closing(?: games)?)`;
  const MOVE = '(?:be |been |get |got )?(?:transition|transitioned|switch|switched|move|moved|change|changed|convert|converted|go|went|shift|shifted)';
  if (re(`${MOVE} from ${toSP} (?:in)?to ${toRP}`).test(x) || re(`${MOVE} (?:in)?to (?:the )?bullpen(?: from ${toSP})?`).test(x)) return scoped ? unscoped() : q('roleShift', { from: 'SP', to: 'RP' });
  if (re(`${MOVE} from ${toRP} (?:in)?to ${toSP}`).test(x) || re(`${MOVE} (?:in)?to (?:the )?(?:starting )?rotation(?: from ${toRP})?`).test(x)) return scoped ? unscoped() : q('roleShift', { from: 'RP', to: 'SP' });

  if (re('(?:make|made|record|recorded|get|got) more (?:career )?starts than (?:he (?:made|had) )?(?:relief appearances|relief outings)').test(x) || re('(?:start|started) more (?:games )?than (?:he )?(?:relieved|pitched in relief|came out of the bullpen)').test(x)) { if (scoped) return null; return catalog.hasStat('GS') ? yes({ type: 'compare', a: 'GS', op: 'gt', b: 'GR', scope: 'career' }) : null; }
  // ---- starter or reliever ----
  if ((m = x.match(re(`(?:be |been |used |considered )?(?:as )?(?:an? |the )?(${MAIN}|${ONLY}|${FULL})? ?(?:used )?(?:as )?(?:an? )?(${SP}|${RP})`)))) {
    const mode = !m[1] ? (ever && !asIs ? 'ever' : ever ? 'ever' : 'is') : re(ONLY).test(m[1]) ? 'only' : 'primary';
    return say(q('pitchRole', { role: role(m[2]), mode }));
  }
  if ((m = x.match(re(`${SPEND} ${MOST} ?(?:as )?(?:an? )?(${SP}|${RP})`)))) return say(q('pitchRole', { role: role(m[1]), mode: 'primary' }));
  if (re(`${SPEND} ${MOST} ?(?:in (?:relief|the bullpen)|out of the bullpen)`).test(x)) return say(q('pitchRole', { role: 'RP', mode: 'primary' }));
  if ((m = x.match(re(`(?:pitch|pitched|work|worked|appear|appeared|used|serve|served) ?(${MAIN}|${ONLY})? ?(?:as an? (${SP}|${RP})|(in relief|out of the bullpen|from the bullpen|out of the pen))`)))) return say(q('pitchRole', { role: m[3] ? 'RP' : role(m[2]), mode: !m[1] ? 'ever' : re(ONLY).test(m[1]) ? 'only' : 'primary' }));
  if ((m = x.match(re(`(${MAIN}|${ONLY}) (?:pitch|pitched|work|worked) (?:as an? (${SP}|${RP})|(in relief|out of the bullpen))`)))) return say(q('pitchRole', { role: m[3] ? 'RP' : role(m[2]), mode: re(ONLY).test(m[1]) ? 'only' : 'primary' }));
  if (re('(?:start|started|make|made|get|got|have|had) (?:an? |any |1 |some )?(?:career |mlb |major league |big league |pitching )*(?:games?|starts?)(?: (?:as|at) (?:an? |the )?(?:pitcher|starting pitcher|starter)| on the mound| pitching)?').test(x) || re('(?:start|started) (?:on the mound|as (?:an? |the )?pitcher)').test(x)) return say(q('pitchRole', { role: 'SP', mode: 'ever' }));
  if (re('(?:make|made|have|had|record|recorded) (?:an? |any |1 |some )?(?:career )?(?:relief|bullpen) (?:appearances?|outings?)').test(x) || re('(?:pitch|pitched|appear|appeared|enter|entered|come|came|work|worked)(?: (?:an?|any|1|some))?(?: games?)? (?:in|on|out of the|from the|out of) (?:relief|bullpen)').test(x) || re('(?:relieve|relieved)(?: (?:an? |any |another )?(?:games?|pitchers?|starters?))?').test(x)) return say(q('pitchRole', { role: 'RP', mode: 'ever' }));
  if (/^(?:start|started)$/.test(x) && (scope.team || scope.when) && scope.team) return no('ambiguous', 'Do you mean his first team, or starting games as a pitcher? No turn used.', [`Did he debut with the ${title(scope.team)}?`, `Did he ever start a game as a pitcher for the ${title(scope.team)}?`]);

  if ((m = x.match(re(`${ONLY} (start|started|relieve|relieved)(?: games)?`)))) return say(q('pitchRole', { role: /^start/.test(m[1]) ? 'SP' : 'RP', mode: 'only' }));

  // ---- designated hitter ----
  const dh = (mode, loose) => { const v = ['is', 'ever', 'primary'].includes(mode) && !scoped ? yes({ type: 'position', pos: 'DH', mode }) : q('dh', { mode }); return loose ? say(v) : v; };
  if ((m = x.match(re(`(?:be |been |used |considered )?(?:as )?(?:an? |the )?(?:(${MAIN})|(${FULL}))? ?(?:used )?(?:as )?(?:an? |the )?${DH}`)))) return dh(m[2] ? 'full' : m[1] ? 'primary' : ever || (!lead && scoped) || !asIs ? 'ever' : 'is', !!m[2]);
  if ((m = x.match(re(`(?:play|played|serve|served|bat|batted|hit|appear|appeared|used|work|worked) ?(${MAIN})? ?(?:(?:an? |any |some )?games? )?(?:as |at )?(?:an? |the )?${DH}`)))) return dh(m[1] ? 'primary' : 'ever');
  if (re(`(?:${MAIN}) (?:play|played|serve|served|bat|batted|hit) (?:as |at )?(?:an? )?${DH}`).test(x)) return dh('primary');
  if (re(`(?:start|started)(?: (?:an? |any |some )?games?)? (?:as |at )(?:an? |the )?${DH}`).test(x)) return dh('start');
  if (re(`${SPEND} ${MOST} ?(?:as |at )(?:an? |the )?${DH}`).test(x)) return dh('primary', true);
  if (re(DH).test(x.replace(/^(?:play|played|for|as) /, ''))) return dh('ever');

  // ---- two or three positions, and most of his career at one ----
  if (!scoped) {
    if ((m = x.match(re(`${SPEND} ${MOST} ?(?:at|as|in|playing) (?:an? |the )?(.+)`))) && posOf(m[1])) return say(yes({ type: 'position', pos: posOf(m[1]), mode: 'primary' }));
    if ((m = x.match(/^(?:be |been )?(?:play |played |appear at |appeared at )?(?:both )?(?:an? |at )?(.+)$/)) && / and /.test(m[1])) {
      const list = m[1].split(' and ').map((v) => posOf(v.replace(/^(?:an? |at |the |play |played )+/, '')));
      if (list.length <= 3 && list.every(Boolean) && new Set(list).size === list.length) return yes({ type: 'positions', positions: list.sort() });
    }
  }
  if (/\b(closers?|closing)\b/.test(x)) return no('no_field', 'The records count saves and relief appearances, but don\'t label closers. No turn used.', ['Was he a relief pitcher?', 'Did he have at least 100 saves in his career?']);
  return null;

  function unscoped() { return no('ambiguous', 'Ask about his whole career when asking whether he changed roles. No turn used.', ['Did he move from starting to relieving?', 'Did he move from relieving to starting?']); }
  function title(s) { return s.replace(/\b[a-z]/g, (c) => c.toUpperCase()); }
}
