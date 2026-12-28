// Writes a structured query back as one plain question. Used for "Did you mean...?", for clarifying choices and to show
// how shorthand was read. Every sentence here parses back to the same query (tests/language.test.js checks that).
const cap = (s) => s.replace(/\b(?!of\b)[a-z]/g, (x) => x.toUpperCase()).replace(/\bSt Louis\b/, 'St. Louis').replace(/^(La|Ny|Sf|Kc)\b/, (x) => x.toUpperCase());
const STAT = { G: ['games', 'game'], AB: ['at-bats', 'at-bat'], R: ['runs', 'run'], H: ['hits', 'hit'], '2B': ['doubles', 'double'], '3B': ['triples', 'triple'], HR: ['home runs', 'home run'], RBI: ['RBI', 'RBI'], SB: ['stolen bases', 'stolen base'], BB: ['walks', 'walk'], W: ['wins', 'win'], L: ['losses', 'loss'], SV: ['saves', 'save'], SO: ['strikeouts', 'strikeout'], SHO: ['shutouts', 'shutout'], CG: ['complete games', 'complete game'], IP: ['innings', 'inning'], GS: ['starts', 'start'], GR: ['relief appearances', 'relief appearance'] };
const AWARD = { MVP: ['an MVP award', 'MVP awards'], CY: ['a Cy Young Award', 'Cy Young Awards'], ROY: ['Rookie of the Year', 'Rookie of the Year awards'], GG: ['a Gold Glove', 'Gold Gloves'], SS: ['a Silver Slugger', 'Silver Sluggers'], WS: ['a World Series', 'World Series titles'], WSMVP: ['World Series MVP', 'World Series MVP awards'], ANY: ['a major award', 'major awards'] };
const POS = { P: 'pitcher', C: 'catcher', '1B': 'first baseman', '2B': 'second baseman', '3B': 'third baseman', SS: 'shortstop', LF: 'left fielder', CF: 'center fielder', RF: 'right fielder', OF: 'outfielder', IF: 'infielder', MIF: 'middle infielder', CIF: 'corner infielder', COF: 'corner outfielder', DH: 'designated hitter', LSI: 'left-side infielder', RSI: 'right-side infielder', UTM: 'up-the-middle player' };
const PLAY = { P: 'pitch', C: 'play catcher', '1B': 'play first base', '2B': 'play second base', '3B': 'play third base', LF: 'play left field', CF: 'play center field', RF: 'play right field', OF: 'play outfield', IF: 'play infield', MIF: 'play middle infield', CIF: 'play corner infield', COF: 'play corner outfield', LSI: 'play on the left side of the infield', RSI: 'play on the right side of the infield', UTM: 'play up the middle' };
const DID = { post: 'made the playoffs', div: 'won the division', pennant: 'won the pennant', wsp: 'reached the World Series', ws: 'won the World Series' };
const SOLE = { trade: 'traded', sign: 'signed as a free agent', amateur: 'signed as an amateur free agent', granted: 'a free agent', draft: 'drafted', rule5: 'taken in the Rule 5 draft', waiver: 'claimed off waivers', release: 'released', purchase: 'sold', expansion: 'taken in the expansion draft' };
const nth = (n) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : { 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] ?? 'th'}`;
const FEAT = { PG: ['throw', 'a perfect game', 'perfect games'], NOH: ['throw', 'a no-hitter', 'no-hitters'], CYC: ['hit for', 'the cycle', null], HR4: ['hit four home runs in one game', '', null], TCB: ['win', 'a batting Triple Crown', 'batting Triple Crowns'], TCP: ['win', 'a pitching Triple Crown', 'pitching Triple Crowns'] };
const LEAGUE = { AL: 'American League', NL: 'National League', AA: 'American Association', PL: 'Players League', 'Negro Leagues': 'Negro Leagues' };

const op = (o, n) => ({ gte: 'at least', gt: 'more than', lte: 'at most', lt: 'fewer than', eq: 'exactly' }[o] + ` ${typeof n === 'number' && n >= 1000 ? n.toLocaleString('en-US') : n}`);
const times = (q) => (q.op === 'gte' && q.n === 1 ? '' : ` ${op(q.op, q.n)} times`);
function when(w) {
  if (!w) return '';
  if (w.from === w.to) return ` in ${w.from}`;
  if (w.to === 9999) return ` after ${w.from - 1}`;
  if (w.from === 1800 && w.to !== 1899) return ` before ${w.to + 1}`;
  if (w.from === 1800) return ' in the 1800s';
  if (w.from % 10 === 0 && w.to === w.from + 9 && w.from !== 1900) return ` in the ${w.from}s`;
  return ` from ${w.from} to ${w.to}`;
}
const place = (p) => (p.division ? `the ${p.league} ${p.division}` : `the ${LEAGUE[p.league]}`);
const country = (c) => (['USA', 'Dominican Republic', 'United Kingdom', 'Bahamas', 'Netherlands', 'Czech Republic', 'Philippines', 'U.S. Virgin Islands', 'Panama Canal Zone'].includes(c) ? `the ${c === 'USA' ? 'United States' : c}` : c === 'Curacao' ? 'Curaçao' : c);

export function describe(q, catalog) {
  const isCity = (t) => catalog.findTeam(t)?.kind === 'city';
  const team = (t) => (isCity(t) ? `a ${cap(t)} team` : `the ${cap(t)}`);
  const side = (s) => (s.team ? `for ${team(s.team)}` : `in ${place(s)}`);
  const w = when(q.when);
  const at = q.team ? ` with ${team(q.team)}` : q.league ? ` in ${place(q)}` : '';
  const within = `${q.team ? ` for ${team(q.team)}` : ''}${q.league ? ` in ${place(q)}` : ''}${w}`;
  const listing = (l, word) => `${l.slice(0, -1).map(team).join(', ')} ${word} ${team(l.at(-1))}`;
  switch (q.type) {
    case 'team': return q.current ? `Does he currently play for ${team(q.team)}?` : `Did he ${q.only ? 'only' : 'ever'} play for ${team(q.team)}${w}?`;
    case 'teams': return q.mode ? `Did he play for ${q.mode === 'one' ? 'exactly one of ' : ''}${listing(q.teams, 'or')}${w}?` : `Did he play for ${q.teams.length === 2 ? 'both ' : 'all of '}${listing(q.teams, 'and')}${w}?`;
    case 'teamSeasons': return `Did he play ${op(q.op, q.n)} season${q.n === 1 ? '' : 's'} for ${q.team ? team(q.team) : 'one team'}${w}?`;
    case 'teamYear': return q.team ? `Did he play for ${team(q.team)} in a season they ${DID[q.did]}${w}?` : `Did he play for a team that ${DID[q.did]}${w}?`;
    case 'postseasonTeams': return `Did he ${q.series === 'WS' ? 'play in a World Series' : 'appear in the postseason'} with ${q.mode ? '' : q.teams.length === 2 ? 'both ' : 'all of '}${listing(q.teams, q.mode ? 'or' : 'and')}${w}?`;
    case 'teamOrder': return `Did he play for ${team(q.team)} ${q.when2} ${team(q.other)}?`;
    case 'returned': return `Did he return to ${q.team ? team(q.team) : 'a former team'}${q.traded ? ' after being traded away' : ''}?`;
    case 'move': {
      const t = q.team ? team(q.team) : null; const many = q.op === 'gte' && q.n === 1 ? '' : ` ${op(q.op, q.n)} times`; const tail = `${w}${many}?`;
      if (q.kind === 'leftFA') return `Did he leave ${t ?? 'a team'} in free agency${tail}`;
      if (q.kind === 'signAny') return t ? `Was he signed by ${t}${tail}` : null;
      if (q.kind === 'sign' || q.kind === 'amateur') return t ? `Did he sign with ${t} as a${q.kind === 'amateur' ? 'n amateur' : ''} free agent${tail}` : `Was he ${SOLE[q.kind]}${tail}`;
      if (q.kind === 'draft') return `Was he ${q.pick ? 'the first overall draft pick' : q.round ? `drafted in the ${nth(q.round)} round` : 'drafted'}${t ? ` by ${t}` : ''}${tail}`;
      if (!t) return `Was he ${SOLE[q.kind]}${tail}`;
      if (q.kind === 'trade' || q.kind === 'purchase') return `Was he ${SOLE[q.kind]}${q.from ? ` from ${team(q.from)}` : ''} ${q.dir === 'to' ? 'to' : q.kind === 'trade' ? 'away from' : 'by'} ${t}${tail}`;
      return `Was he ${SOLE[q.kind]} by ${t}${tail}`;
    }
    case 'teamCount': return q.op === 'eq' && q.n === 1 ? 'Did he play for only one team?' : `Did he play for ${op(q.op, q.n)} teams?`;
    case 'mostTeam': return q.unit === 'seasons' ? `Did he play more seasons for ${team(q.team)} than any other team?` : `Did he play more games for ${team(q.team)} than any other team${w}?`;
    case 'share': return `Did he play ${q.op === 'gte' ? 'at least' : 'more than'} half his career games ${side(q)}?`;
    case 'topShare': return `Did he play more than half his career games in one ${q.kind}?`;
    case 'mostPlace': return `Did he play most of his ${q.unit === 'seasons' ? 'seasons' : 'career'} in ${place(q)}?`;
    case 'moreGames': return `Did he play more ${q.unit} ${side(q.a)} than ${side(q.b)}?`;
    case 'places': return `Did he play in both ${q.places.map(place).join(' and ')}?`;
    case 'placeCount': return q.op === 'eq' && q.n === 1 ? `Did he play in only one ${q.kind}?` : `Did he play in ${op(q.op, q.n)} ${q.kind}s?`;
    case 'league': return q.current ? `Does he currently play in ${place(q)}?` : `Did he ${q.only ? 'only' : 'ever'} play in ${place(q)}${w}?`;
    case 'debutMost': return 'Did he play the most games for his debut team?';
    case 'endTeam': return `Did he ${q.at === 'debut' ? 'debut' : 'finish his career'} ${q.team ? `with ${team(q.team)}` : `in ${place(q)}`}?`;
    case 'finishDebut': return 'Did he finish his career with his original team?';
    case 'position': return q.mode === 'ever' ? (q.pos === 'DH' ? 'Was he ever a designated hitter?' : `Did he ever ${PLAY[q.pos] ?? `play ${POS[q.pos]}`}${within}?`) : `${q.mode === 'primary' ? 'Was he primarily a' : within ? 'Was he a' : 'Is he a'}${/^[aeiou]/.test(POS[q.pos]) ? 'n' : ''} ${POS[q.pos]}${within}?`;
    case 'pitchRole': { const n = q.role === 'SP' ? 'starting pitcher' : 'relief pitcher'; return q.mode === 'ever' ? `Did he ever ${q.role === 'SP' ? 'start a game as a pitcher' : 'make a relief appearance'}${within}?` : `Was he ${{ is: 'a', primary: 'primarily a', only: 'only a' }[q.mode]} ${n}${within}?`; }
    case 'roleBoth': return `Did he pitch both as a starter and a reliever${within}?`;
    case 'roleShift': return q.from === 'SP' ? 'Did he move from starting to relieving?' : 'Did he move from relieving to starting?';
    case 'dh': return { is: `Was he a designated hitter${within}?`, ever: `Did he ever play designated hitter${within}?`, primary: `Was he primarily a designated hitter${within}?`, full: `Was he a full-time designated hitter${within}?`, start: `Did he ever start a game as a designated hitter${within}?` }[q.mode];
    case 'positions': return `Did he play both ${q.positions.map((x) => (x === 'DH' ? 'designated hitter' : PLAY[x]?.startsWith('play ') ? PLAY[x].slice(5) : POS[x])).join(' and ')}?`;
    case 'role': return { twoWay: 'Was he a two-way player?', hitter: 'Is he a hitter?', pitcher: 'Is he a pitcher?' }[q.role];
    case 'bats': return q.hand === 'S' ? 'Was he a switch hitter?' : `Did he bat ${q.hand === 'L' ? 'left' : 'right'}-handed?`;
    case 'throws': return `Did he throw ${q.hand === 'L' ? 'left' : 'right'}-handed?`;
    case 'award':
      if (q.award === 'HOF') return 'Is he in the Hall of Fame?';
      if (q.award === 'AS') return `Was he an All-Star${times(q)}${at}${w}?`;
      return `Did he win ${q.op === 'gte' && q.n === 1 ? AWARD[q.award][0] : `${op(q.op, q.n)} ${AWARD[q.award][1]}`}${at}${w}?`;
    case 'awardBoth': return q.award === 'AS' ? 'Was he an All-Star in both leagues?' : `Did he win ${AWARD[q.award][1]} in both leagues?`;
    case 'awardRun': return q.award === 'ANY' ? 'Did he win the same award in consecutive seasons?' : q.award === 'AS' ? 'Was he an All-Star in consecutive seasons?' : `Did he win ${AWARD[q.award][1]} in consecutive seasons?`;
    case 'awardTeams': if (q.award === 'AS') return `Was he an All-Star with ${op(q.op, q.n)} team${q.n === 1 ? '' : 's'}?`;
      return `Did he win ${AWARD[q.award]?.[1] ?? 'All-Star selections'} with ${op(q.op, q.n)} team${q.n === 1 ? '' : 's'}?`;
    case 'awardDebut': return `Did he win ${AWARD[q.award][0]} with ${q.same ? 'his debut team' : 'a different team than his debut team'}?`;
    case 'postseason': return q.series === 'WS' ? `Did he play in a World Series${at}${w}?` : `Did he appear in the postseason${at}${w}?`;
    case 'postPitch': return `Did he pitch in ${q.series === 'WS' ? 'the World Series' : 'the postseason'}?`;
    case 'postseasonHR': return q.op === 'gte' && q.n === 1 ? `Did he hit a postseason home run${w}?` : `Did he hit ${op(q.op, q.n)} postseason home runs${w}?`;
    case 'wsHR': return q.op === 'gte' && q.n === 1 ? 'Did he hit a World Series home run?' : `Did he hit ${op(q.op, q.n)} World Series home runs?`;
    case 'stat': return `Did he have ${amount(q)}${q.team ? ` for ${team(q.team)}` : ''} ${q.scope === 'season' ? 'in a single season' : 'in his career'}${w}?`;
    case 'sameSeason': {
      const [a, ...rest] = q.all; const part = (c) => (c.award ? `win ${AWARD[c.award][0]}` : `have ${amount(c)}`);
      if (q.lacks?.length) return `Did he ${part(a)} in a season without winning ${AWARD[q.lacks[0]][0]} that year?`;
      return `Did he ${[part(a), ...rest.map((c) => (c.award ? part(c) : amount(c)))].join(' and ')} in the same season${w}?`;
    }
    case 'compare': return `Did he have more ${STAT[q.a][0]} than ${STAT[q.b][0]} in ${q.scope === 'career' ? 'his career' : 'a single season'}?`;
    case 'led': return q.stat === 'AVG' ? `Did he win ${q.op === 'gte' && q.n === 1 ? 'a batting title' : `${op(q.op, q.n)} batting titles`}${q.league ? ` in ${place(q)}` : ''}${w}?` : `Did he lead ${q.league ? place(q) : 'his league'} in ${STAT[q.stat][0]}${times(q)}${w}?`;
    case 'feat': { const [v, a, many] = FEAT[q.feat]; return `Did he ${v}${q.op === 'gte' && q.n === 1 || !many ? `${a ? ` ${a}` : ''}${times(q)}` : ` ${op(q.op, q.n)} ${many}`}${w}?`; }
    case 'age': return q.op === 'eq' ? `Did he debut at age ${q.n}?` : q.at === 'debut' ? `Did he debut ${q.op === 'lt' ? 'before' : 'after'} turning ${q.n}?` : `Did he play after turning ${q.n}?`;
    case 'decadeCount': return `Did he play in ${op(q.op, q.n)} different decades?`;
    case 'played': return `Did he play${w}?`;
    case 'debut': return `Did he debut${w}?`;
    case 'lastYear': return `Did he retire${w}?`;
    case 'rostered': return q.value ? 'Is he currently on a major league team?' : 'Is he currently without a major league team?';
    case 'active': return q.value ? 'Is he still active?' : 'Is he retired?';
    case 'seasons': return `Did he play ${op(q.op, q.n)} seasons?`;
    case 'country': return `Was he born ${q.not ? 'outside' : 'in'} ${country(q.country)}?`;
    default: return null;
  }
  function amount(c) {
    if (c.stat === 'AVG') return `a batting average ${{ gte: 'of at least', gt: 'over', lte: 'of at most', lt: 'under', eq: 'of exactly' }[c.op]} ${c.n.toFixed(3).replace(/^0/, '')}`;
    if (c.stat === 'ERA') return `an ERA ${{ gte: 'of at least', gt: 'over', lte: 'of at most', lt: 'under', eq: 'of exactly' }[c.op]} ${c.n.toFixed(2)}`;
    if (c.op === 'gte' && c.n === 1 && ['H', 'HR', 'W', 'L', 'SO', 'SV', 'SB', 'SHO', 'CG', '2B', '3B', 'GS', 'GR'].includes(c.stat)) return `a ${STAT[c.stat][1]}`;
    return `${op(c.op, c.n)} ${STAT[c.stat][0]}`;
  }
}
