// Small slips in how a question is typed: grammar, a missing or wrong article, "she" for "he". Works on normalised text.
// It only proposes the corrected wording. The caller asks before using it.
const BASE = { played: 'play', plays: 'play', playing: 'play', won: 'win', wins: 'win', winning: 'win', threw: 'throw', throws: 'throw', thrown: 'throw', hits: 'hit', stole: 'steal', steals: 'steal', stolen: 'steal', led: 'lead', leads: 'lead', made: 'make', makes: 'make', went: 'go', pitched: 'pitch', pitches: 'pitch', caught: 'catch', batted: 'bat', bats: 'bat', debuted: 'debut', retired: 'retire', retires: 'retire', started: 'start', starts: 'start', finished: 'finish', spent: 'spend', had: 'have', has: 'have', got: 'get', appeared: 'appear', appears: 'appear', reached: 'reach', signed: 'sign', switched: 'switch', returned: 'return', joined: 'join' };
const DONE = { play: 'played', win: 'won', throw: 'thrown', steal: 'stolen', lead: 'led', make: 'made', pitch: 'pitched', catch: 'caught', retire: 'retired', appear: 'appeared', plays: 'played', wins: 'won' };
const JOB = '(?:(?:left|right) handed |switch |starting |relief |designated |professional |utility )?(?:pitcher|catcher|hitter|batter|outfielder|infielder|shortstop|starter|reliever|closer|(?:first|second|third|1st|2nd|3rd) baseman|(?:left|right|center) fielder|(?:middle|corner) (?:infielder|outfielder)|lefty|righty|hall of famer|all star|rookie)';
const COUNTED = { homer: 'homers', 'home run': 'home runs', hit: 'hits', win: 'wins', save: 'saves', steal: 'steals', strikeout: 'strikeouts', double: 'doubles', triple: 'triples', season: 'seasons', team: 'teams' };
const an = (w) => (/^(?:[aeio]|mvp|al |nl |rbi|hr)/.test(w) ? 'an' : 'a'); // "a utility player", "a united states..."

export function tidy(r) {
  let s = r.replace(/^(is|was|did|does|has|had) she\b/, '$1 he').replace(/^(is|was|has|did) he (?:a|an) (?=retired$|active$)/, '$1 he ');
  s = s.replace(/^((?:did|does) he(?: ever| also| once)?) ([a-z]+)\b/, (m, a, v) => (Object.hasOwn(BASE, v) ? `${a} ${BASE[v]}` : m));
  s = s.replace(/^((?:has|had) he(?: ever| also| once)?) ([a-z]+)\b/, (m, a, v) => (Object.hasOwn(DONE, v) ? `${a} ${DONE[v]}` : m));
  s = s.replace(/^was he (ever )?(?:play|played|plays) (?=(?:for|with|on|in|at)\b)/, 'did he $1play ').replace(/^is he (?:play|plays) (?=(?:for|with|on|in|at)\b)/, 'does he play ').replace(/^he plays? (?=(?:for|with|on|in|at)\b)/, 'did he play ');
  s = s.replace(/^(is|was) he retire$/, '$1 he retired').replace(/^(is|was) he in active$/, '$1 he inactive');
  s = s.replace(new RegExp(`^((?:is|was) he(?: ever)?) (${JOB})(?=$| for| with| on| in)`), (_, a, j) => `${a} ${an(j)} ${j}`);
  s = s.replace(/\b(an?) (pitcher|catcher|hitter|batter|outfielder|infielder|starter|reliever|closer|gold glove|silver slugger|all star|mvp|cy young)s\b(?= |$)(?! award)/g, '$1 $2');
  s = s.replace(/\ba (?=(?:all star|outfielder|infielder|mvp|american|active)\b)/g, 'an ').replace(/\ban (?=(?:pitcher|catcher|hitter|batter|shortstop|starter|starting|reliever|relief|closer|left|right|first|second|third|switch|gold|silver|cy|rookie|hall|world|utility|designated)\b)/g, 'a ');
  return s.replace(/(?<!x )\b(\d+) (homer|home run|hit|win|save|steal|strikeout|double|triple|season|team)(?=$| in | for | with | during )/g, (m, n, w) => (n === '1' ? m : `${n} ${COUNTED[w]}`));
}
