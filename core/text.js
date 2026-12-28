// Text normalising shared by the question interpreter and name matching.
export const stripAccents = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');

const WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const DECADES = { twenties: 20, thirties: 30, forties: 40, fifties: 50, sixties: 60, seventies: 70, eighties: 80, nineties: 90 };

function numberWords(s) {
  s = s.replace(/\b(twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety) (one|two|three|four|five|six|seven|eight|nine)\b/g, (_, a, b) => WORDS[a] + WORDS[b]);
  s = s.replace(new RegExp(`\\b(${Object.keys(WORDS).join('|')})\\b`, 'g'), (w) => WORDS[w]);
  s = s.replace(/\b(\d+) hundred\b/g, (_, n) => n * 100).replace(/\ba hundred\b/g, '100');
  return s.replace(/\b(\d+) thousand\b/g, (_, n) => n * 1000).replace(/\ba thousand\b/g, '1000');
}

// `fix: false` leaves out the repairs of plain misspellings, so the caller can tell that one was needed.
export function normalizeQuestion(text, { fix = true } = {}) {
  let s = stripAccents(String(text)).toLowerCase().replace(/[\u2018\u2019\u02bc`]/g, "'").replace(/[\u2010-\u2015]/g, '-');
  s = s.replace(/\b(is|was|did|does|has|had|do|were|are|have)n't\b/g, '$1 not').replace(/\bhe's\b/g, 'he is').replace(/\bcan't\b/g, 'can not');
  s = s.replace(/\b(is|was|did|does|has|had|do|were|are|have)nt\b/g, '$1 not');
  s = s.replace(/(\d),(\d{3})\b/g, '$1$2').replace(/(\d)\s*%/g, '$1 percent');
  s = s.replace(/(^|[^\d])\.(\d{3})\b/g, '$10.$2');
  s = s.replace(/\bst\./g, 'st').replace(/\ba's\b/g, 'athletics').replace(/\b([an])\.\s?l\b\.?/g, '$1l').replace(/\br\.?b\.?i\.?'?s?\b/g, 'rbi').replace(/\be\.r\.a\.?/g, 'era');
  s = s.replace(/(\d+)\s*\+/g, '$1 or more');
  s = s.replace(/'(\d0)s\b/g, '$1s').replace(/(\d0)'s\b/g, '$1s').replace(/'s\b/g, '').replace(/'/g, '');
  s = s.replace(/\b(\d+)\s*[-/]\s*(\d+)\b/g, '$1 x $2').replace(/-/g, ' ');
  s = s.replace(/[^a-z0-9. ]+/g, ' ').replace(/\.(?!\d)/g, ' ').replace(/\s+/g, ' ').trim();
  s = numberWords(s);
  if (fix) s = s.replace(/\brook(?:y|ey)\b/g, 'rookie').replace(/\b(more|less|fewer|better|higher|lower|greater) then\b/g, '$1 than').replace(/\b(red|white) socks\b/g, '$1 sox');
  s = s.replace(/\brookies\b/g, 'rookie');
  s = s.replace(/\blhp\b/g, 'left handed pitcher').replace(/\brhp\b/g, 'right handed pitcher').replace(/\b(\d+) ?x (?!\d)/g, '$1 times ').replace(/\b([a-z]{3,})(\d{2,})/g, '$1 $2');
  // Spellings and nicknames that can only mean one thing.
  s = s.replace(/\b(first|second|third|1st|2nd|3rd) base man\b/g, '$1 baseman').replace(/\bcubb(?:ie|y)s?\b/g, 'cubs').replace(/\bphils\b/g, 'phillies').replace(/\bphilly\b/g, 'philadelphia').replace(/\bcy youngs\b/g, 'cy young').replace(/\bhall of famers\b/g, 'hall of famer').replace(/\brosters\b/g, 'roster').replace(/\b(red|white) sox(?:es|s)\b/g, '$1 sox');
  if (fix) s = s.replace(/\b(first|second|third|1st|2nd|3rd) bas(?:e?m[ae]n|e m[ae]n|eball ?m[ae]n)\b/g, '$1 baseman').replace(/\b(in|out|mid) fielders?\b/g, '$1fielder').replace(/\bout field\b/g, 'outfield').replace(/\b(?:cy|sy|si|psy|cye|sigh) (?:young?s?|yung|yong|youg|yound|yuong)\b/g, 'cy young').replace(/\bhall (?:of|if|o|og|fo) f(?!amers?\b)\w{0,4}\b/g, 'hall of fame').replace(/\b(red|white) s[oa]x[sx]?e?s?\b/g, '$1 sox').replace(/\bphillys\b/g, 'phillies').replace(/\bborne?d\b/g, 'born').replace(/\bteems?\b/g, 'team');
  if (fix) s = s.replace(/^((?:did|does|do|has) (?:he|she|they)(?: ever)?) (?:pla|plya|paly|ply|plat|plau|pley|palyed|plaid|playd|plaed|pay|lay) (?=(?:for|in|with|on|at|only|more|any|short|shortstop|first|second|third|left|right|center|outfield|infield|catcher|both)\b)/, '$1 play ');
  // Common run-together forms and shorthand that can only mean one thing.
  s = s.replace(/\b(left|right)(handed|hander|handers|hand)\b/g, '$1 $2').replace(/\bleft(?:ie|y)s?\b/g, 'lefty').replace(/\bright(?:ie|y)s?\b/g, 'righty').replace(/\bswitch(hitter|hitting)\b/g, 'switch $1');
  s = s.replace(/\b(\d{2,})(hrs?|homers?|rbis?|sbs?|hits|wins|ks|k|saves|steals)\b/g, '$1 $2').replace(/\bnohitters?\b/g, 'no hitter');
  s = s.replace(/\b(?:19 )?(twenties|thirties|forties|fifties|sixties|seventies|eighties|nineties)\b/g, (_, w) => `19${DECADES[w]}s`);
  s = s.replace(/\b(?<!\d)([2-9]0)s\b/g, '19$1s');
  return s;
}

const SUFFIX = /\b(jr|sr|ii|iii|iv)$/;
export function parseName(raw) {
  let s = stripAccents(String(raw)).toLowerCase().trim();
  let debut = null;
  s = s.replace(/\(?\s*(?:debut(?:ed)?)?\s*\b(1[89]\d\d|20\d\d)\b\s*\)?\s*$/, (_, y) => { debut = Number(y); return ''; });
  s = s.replace(/[.'\u2018\u2019`]/g, '').replace(/[^a-z ]+/g, ' ').replace(/\s+/g, ' ').trim();
  s = s.replace(/ junior$/, ' jr').replace(/ senior$/, ' sr');
  const suffix = s.match(SUFFIX)?.[1] ?? null;
  const base = s.replace(SUFFIX, '').trim();
  return { base, compact: base.replace(/ /g, ''), suffix, debut, words: base ? base.split(' ').length : 0 };
}
