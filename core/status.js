// Is he active, retired, or on a major league team now? Active means he hasn't retired from professional baseball, signed or not.
// Being on a team is a separate question. A free agent is active and has no team.
const NOW = /\b(?:currently|current|right now|now|today|still|at the moment|presently|at present|these days|as of (?:now|today)|nowadays|this (?:year|season|winter|offseason)|yet|already|officially|actually|really)\b/g;
const BIG = '(?:mlb|major leagues?|big leagues?|professional|pro)'; const CLUB = '(?:baseball )?(?:teams?|clubs?|rosters?|organizations?|franchises?|ballclubs?)(?: rosters?)?';
const A_TEAM = `(?:(?:an?|any|some|one|the) )?(?:active |actual )?(?:${BIG} )?(?:40 man |26 man |active )?${CLUB}(?: in (?:the )?(?:mlb|majors|major leagues|big leagues))?`;
const HAVE = [`(?:play|playing|plays|played|signed|under contract|employed|rostered|contracted|suit up|on|a member of|part of|with)(?: (?:for|on|with|by|to|in))? ${A_TEAM}`, `(?:have|has|got|having|belong to|belongs to) ${A_TEAM}`,
  '(?:signed|under contract|on contract|rostered|employed)(?: by anyone| with anyone)?', '(?:have|has|got) an? (?:mlb |major league )?(?:contract|deal|job)',
  '(?:play|playing|plays)?(?: ?in)? ?(?:the )?(?:mlb|majors|major leagues?|big leagues?|bigs)(?: player)?', `an? (?:mlb|major league|big league) player`];
const LACK = [`(?:without|not on|not with|not signed (?:to|with|by)|between) ${A_TEAM}`, '(?:unsigned|teamless|clubless|not signed)', `have no ${CLUB}`];
const whole = (l, x) => l.some((p) => new RegExp(`^${p}$`).test(x));

// r is the normalised question. Returns a query, a refusal, or null when the question is about something else.
export function statusPhrase(r, { no, yes }) {
  const m = r.match(/^(?:(is|does|do|has|are|was|did|will) )?(?:(?:he|she|they|it|(?:the |this )?(?:mystery |secret )?(?:player|guy|person|man)) )?(.+)$/); if (!m) return null;
  const now = NOW.test(m[2]); NOW.lastIndex = 0; const past = ['was', 'did'].includes(m[1]);
  const b = m[2].replace(NOW, ' ').replace(/\s+/g, ' ').trim(); if (/\b(1[89]\d\d|20\d\d|\d\ds)\b/.test(b)) return null;
  // Free agency in the present. The rosters say who has a major league club, not who is signed in Japan, Mexico or the minors.
  if (/^(?:an? )?(?:active |unsigned |available )?(?:mlb |major league )?free agent$/.test(b) && (now || m[1] === 'is')) return no('ambiguous', 'The rosters show who has a major league team, but not who is signed somewhere else, so "free agent" can\'t be told for certain. Ask one of these. No turn used.', ['Is he still active?', 'Is he currently on a major league team?']);
  if (/^(?:an? )?(?:inactive|not active|not playing|done playing|finished playing|no longer (?:active|playing|an active player)|hung (?:them|it) up|hang (?:them|it) up|not an active)(?: player)?$/.test(b) && !past) return yes({ type: 'active', value: false });
  if (/^(?:not retired|(?:an? )?active(?: (?:mlb|major league|big league|baseball|professional))*(?: player)?)$/.test(b) && !past) return yes({ type: 'active', value: true });
  if (/^(?:an? )?(?:(?:former|ex) (?:player|major leaguer|mlb player)|retired(?: (?:mlb|major league|baseball|professional))*(?: (?:player|from baseball|from playing|from the (?:game|sport|majors|mlb)))?)$/.test(b) && !(past && now)) return yes({ type: 'active', value: false });
  if (/^(?:playing|play)$/.test(b) && ['is', 'does'].includes(m[1])) return yes({ type: 'active', value: true });
  if (past || m[1] === 'will') return null;
  if (!m[1] && !now) return null; // "mlb team?" on its own says too little
  if (whole(LACK, b)) return yes({ type: 'rostered', value: false });
  if (whole(HAVE, b)) return yes({ type: 'rostered', value: true });
  return null;
}
