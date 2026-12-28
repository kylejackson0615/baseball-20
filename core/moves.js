// Wording about how a player joined and left clubs: trades, signings, the draft, waivers, releases and sales.
import { teamList } from './clubs.js';
const re = (s) => new RegExp(`^${s}$`);
const BE = '(?:be |been |get |got |become |became |was )?';
const VIA = '(?:in|by|via|through|as part of|from)';
const ARRIVE = '(?:arrive|arrived|land|landed|end up|ended up|wind up|wound up|come|came|go|went|get|got|move|moved|be sent|been sent|sent|be shipped|been shipped|shipped|join|joined)';
const NTH = { first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10 };

export function movePhrase(raw, h) {
  const { catalog, yes, no, takeWhen, takeCount } = h;
  if (!/\b(trade[ds]?|trading|dealt|swapped|sign|signs|signed|signing|resigned|draft|drafted|undrafted|pick|picked|waivers?|claim|claimed|released?|cut|sold|sell|bought|buy|purchased?|acquired?|free agen(?:t|cy)|extension|expansion|rule 5)\b/.test(raw)) return null;
  if (/\bseason\b.*\bmost valuable\b/.test(raw)) return null;
  let b = raw.replace(/\b(ever|actually|also|directly|originally|later|initially)\b/g, ' ').replace(/\s+/g, ' ').trim();
  const w = takeWhen(b); if (w.error) return w.error;
  let x = w.rest.replace(/\s+/g, ' ').trim(); if (w.when) x = x.replace(/ (?:in|during|the)$/, '');
  if (/\bextension\b/.test(x)) return no('no_field', 'Contract extensions are not in the transaction records, so that can\'t be answered. No turn used. Trades, free-agent signings, the draft, waiver claims and releases are covered.');
  if (/\bminor league (?:contract|deal|signing|free agent)\b/.test(x)) return no('no_field', 'The records don\'t separate minor league contracts from other signings. No turn used.');
  if (/\binternational\b/.test(x)) return no('no_field', 'The records don\'t label international signings. Ask whether he signed as an amateur free agent, or where he was born. No turn used.', ['Did he sign as an amateur free agent?', 'Was he born outside the United States?']);
  if (/\bplaced on waivers\b|\bwaived\b/.test(x)) return no('no_field', 'The records list waiver claims, not players who cleared waivers. Ask "Was he claimed off waivers?" No turn used.', ['Was he claimed off waivers?']);

  x = x.replace(/\b(?:dealt|swapped)\b/g, 'traded').replace(/\b(?:(?:an? |the )?trade deal)\b/g, 'a trade');
  // How often: "more than once", "twice", "at least 3 times".
  let op = 'gte'; let n = 1;
  x = x.replace(/ (?:more than once|more than 1 times?|multiple times|several times|on multiple occasions)\b/, () => { n = 2; return ''; }).replace(/ (?:exactly|only|just) (?:once|1 times?)$/, () => { op = 'eq'; return ''; }).replace(/ (?:at least )?once$/, '');
  if (/ (?:twice|times?)$|\d+ times?$/.test(x)) { const c = takeCount(x); if (c.n !== undefined) { op = c.op; n = c.n; x = c.rest; } }
  x = x.replace(/\s+/g, ' ').trim();
  const team = (t) => { const l = teamList(t, catalog); return l?.teams.length === 1 ? l.teams[0] : null; };
  const q = (kind, dir, t, more = {}) => { const id = t === undefined ? undefined : team(t); if (t !== undefined && !id) return null; return catalog.hasMoves ? yes({ type: 'move', kind, dir: id ? dir : undefined, team: id ?? undefined, op, n, when: w.when, ...more }) : gone(); };
  const say = (v) => (v?.ok ? { ...v, explain: true } : v);
  let m; let v;
  const tries = [
    // ---- trades ----
    () => (m = x.match(re(`(?:return|returned|go back|went back|come back|came back) to (.+?) after (?:he was |being |getting |they )?traded?(?: him)?(?: away)?(?: from (?:them|there)| by them)?`))) && back(m[1]),
    () => (m = x.match(re(`${BE}traded(?: away)?(?: (?:by|from) (.+?))? and (?:then )?(?:return|returned|come back|came back|go back|went back)(?: to (?:them|the team))?`))) && back(m[1] ?? 'a team'),
    () => (m = x.match(re(`${BE}traded(?: away)? (?:from|by) (.+) to (.+)`))) && team(m[1]) && q('trade', 'to', m[2], { from: team(m[1]) }),
    // Receiving club first, then sending club, in the orders people use.
    () => pair(x.match(re(`${BE}traded(?: over)? to (.+) (?:from|by) (.+)`)), 1, 2),
    () => pair(x.match(re(`${BE}(?:acquired|obtained) by (.+) (?:from (.+) ${VIA} (?:an? |the )?trade|${VIA} (?:an? |the )?trade (?:from|with) (.+))`)), 1, 2),
    () => pair(x.match(re(`(.+) (?:acquire|acquired|get|got|obtain|obtained|land|landed) him (?:from (.+) ${VIA} (?:an? |the )?trade|${VIA} (?:an? |the )?trade (?:from|with) (.+))`)), 1, 2),
    () => pair(x.match(re(`(.+) (?:trade|traded) for him (?:from|with) (.+)`)), 1, 2),
    () => pair(x.match(re(`(.+) (?:trade|traded|send|sent) him to (.+?)(?: ${VIA} (?:an? |the )?trade)?`)), 2, 1),
    () => pair(x.match(re(`${ARRIVE} from (.+) to (.+) ${VIA} (?:an? |the )?trade`)), 2, 1),
    () => pair(x.match(re(`${ARRIVE} (?:in |at |to |with |on )?(.+) from (.+) ${VIA} (?:an? |the )?trade`)), 1, 2),
    () => (m = x.match(re(`${BE}(?:acquired|obtained) from (.+) ${VIA} (?:an? |the )?trade`)) ?? x.match(re(`${BE}(?:acquired|obtained) ${VIA} (?:an? |the )?trade (?:from|with) (.+)`))) && q('trade', 'from', m[1]),
    () => (m = x.match(re(`${ARRIVE} (?:in |at |to |with |on )?(.+) ${VIA} (?:an? |the )?trade`)) ?? x.match(re(`(?:the |an? |any )?trade (?:that )?(?:send|sent|bring|brought|take|took|land|landed) him to (.+)`))) && q('trade', 'to', m[1]),
    () => (m = x.match(re(`${BE}traded(?: over)? to (.+)`))) && q('trade', 'to', m[1]),
    () => (m = x.match(re(`${BE}traded (?:away )?(?:from|by|away by) (.+)`))) && q('trade', 'from', m[1]),
    () => (m = x.match(re(`${BE}(?:acquired|obtained) (?:by (.+) )?${VIA} (?:an? |the )?trade(?: by (.+))?`))) && ((m[1] ?? m[2]) ? q('trade', 'to', m[1] ?? m[2]) : say(q('trade'))),
    () => (m = x.match(re(`(.+) (?:trade|traded) for him`))) && q('trade', 'to', m[1]),
    () => (m = x.match(re(`(.+) (?:acquire|acquired|get|got|obtain|obtained|land|landed) him ${VIA} (?:an? |the )?trade`))) && q('trade', 'to', m[1]),
    () => (m = x.match(re('(.+) (?:trade|traded) him(?: away)?'))) && q('trade', 'from', m[1]),
    () => (m = x.match(re(`(?:join|joined|go to|went to|come to|came to|arrive with|arrived with) (.+) ${VIA} (?:an? |the )?trade`))) && q('trade', 'to', m[1]),
    () => (m = x.match(re(`(?:leave|left|depart|departed) (.+) ${VIA} (?:an? |the )?trade`))) && q('trade', 'from', m[1]),
    () => re(`${BE}(?:traded(?: away)?|(?:involved |included |part )?(?:in |of )?(?:an? |any )?trades?)`).test(x) && q('trade'),
    // ---- free agency and signings ----
    () => (m = x.match(re(`(?:leave|left|depart|departed)(?: from)? (.+) ${VIA.replace('from', 'as')} (?:an? )?free agen(?:cy|t)`))) && (GENERIC.test(m[1]) ? q('leftFA') : q('leftFA', 'from', m[1])),
    () => (m = x.match(re(`${BE}(?:sign|signed) (?:with|by|to|for) (.+) as an amateur(?: free agent)?`)) ?? x.match(re(`${BE}(?:sign|signed) as an amateur(?: free agent)? (?:with|by) (.+)`))) && q('amateur', 'to', m[1]),
    () => re(`${BE}(?:sign|signed)?(?: as)?(?: an)? ?amateur free agent`).test(x) && q('amateur'),
    () => (m = x.match(re(`${BE}(?:sign|signed|join|joined|go to|went to) (?:with |by |to )?(.+) (?:as an? free agent|${VIA} free agency)`)) ?? x.match(re(`${BE}(?:sign|signed) as an? free agent (?:with|by) (.+)`)) ?? x.match(re(`(.+) (?:sign|signed|get|got|add|added) him (?:as an? free agent|${VIA} free agency)`)) ?? x.match(re(`(?:be |been )?an? free agent signing (?:by|of|for) (.+)`))) && q('sign', 'to', m[1]),
    () => re(`(?:${BE}(?:sign|signed) (?:as an? free agent|in free agency)|(?:sign|signed) an? free agent (?:contract|deal))`).test(x) && q('sign'),
    () => re(`${BE}(?:an? )?free agent|(?:reach|reached|test|tested|enter|entered) free agency`).test(x) && say(q('granted')),
    () => (m = x.match(re(`${BE}(?:sign|signed|re sign|resigned) (?:with|by|to|an? (?:contract|deal) with) (.+)`)) ?? x.match(re('(.+) (?:sign|signed) him'))) && say(q('signAny', 'to', m[1])),
    // ---- drafts ----
    () => (m = x.match(re(`${BE}(?:selected |taken |picked |drafted |chosen )?(?:in |a )?(?:the |an )?expansion draft(?: pick)?(?: (?:by|of) (.+))?`)) ?? x.match(re(`${BE}(?:selected|taken|picked|drafted|chosen) by (.+) in (?:the |an )?expansion draft`))) && q('expansion', 'to', m[1]),
    () => (m = x.match(re(`${BE}(?:selected |taken |picked |drafted |chosen )?(?:in |a )?(?:the )?rule 5 (?:draft(?: pick)?|pick|draftee|selection)(?: (?:by|of) (.+))?`)) ?? x.match(re(`${BE}(?:selected|taken|picked|drafted|chosen) by (.+) in the rule 5 draft`))) && q('rule5', 'to', m[1]),
    () => (m = x.match(re(`${BE}(?:drafted |selected |taken |picked )?(?:with |as )?(?:an? |the )?(?:first|1st|number 1|no 1) (?:overall )?(?:draft )?(?:pick|selection|overall)(?: overall)?(?: (?:in|of) (?:the|his) draft)?(?: (?:by|of) (.+))?`))) && /overall|number 1|no 1/.test(x) && q('draft', 'to', m[1], { pick: 1 }),
    () => (m = x.match(re(`${BE}(?:drafted |selected |taken |picked |chosen )?(?:by (.+) )?(?:in |a |an |as a )?(?:the )?(\\w+) round(?: (?:draft )?(?:pick|selection|choice))?(?: (?:of|in) the(?: amateur)? draft)?(?: (?:by|of) (.+))?`))) && nth(m[2]) && q('draft', 'to', m[1] ?? m[3], { round: nth(m[2]) }),
    () => (m = x.match(re(`${BE}(?:drafted|selected in the (?:amateur )?draft|taken in the (?:amateur )?draft|an? draft pick)(?: (?:by|of) (.+))?`)) ?? x.match(re(`${BE}(?:selected|taken|picked|chosen) by (.+) in the (?:amateur )?draft`)) ?? x.match(re('(.+) draft(?:ed)? him'))) && q('draft', 'to', m[1]),
    // ---- waivers, releases, sales ----
    () => (m = x.match(re(`${BE}claimed(?: (?:off|off of|on|from))? waivers(?: by (.+))?`)) ?? x.match(re(`${BE}claimed by (.+?)(?: (?:off|off of|on|from) waivers)?`)) ?? x.match(re(`(.+) claim(?:ed)? him(?: (?:off|off of|on|from) waivers)?`)) ?? x.match(re(`(?:join|joined|go to|went to) (.+) (?:on|via|through|off) (?:an? )?waivers?(?: claim)?`)))
      && q('waiver', 'to', m[1]),
    () => re(`${BE}(?:an? )?waiver claim`).test(x) && q('waiver'),
    () => (m = x.match(re(`${BE}(?:released|cut)(?: (?:by|from) (.+))?`)) ?? x.match(re('(.+) (?:release|released|cut) him'))) && q('release', 'from', m[1]),
    () => (m = x.match(re(`${BE}(?:sold|purchased|bought)(?: (to|by|from) (.+))?`))) && (m[1] ? q('purchase', m[1] === 'from' || (m[1] === 'by' && /^\S*\s*sold/.test(x)) ? 'from' : 'to', m[2]) : q('purchase')),
    () => (m = x.match(re('(.+) (?:buy|bought|purchase|purchased) him(?: (?:from|off) (.+))?'))) && !m[2] && q('purchase', 'to', m[1]),
    () => (m = x.match(re('(.+) (?:sell|sold) him'))) && q('purchase', 'from', m[1]),
  ];
  for (const t of tries) { v = t(); if (v) return v; }
  if (/\btraded?\b|\btrades\b/.test(x)) {
    if (!catalog.hasMoves) return gone();
    if (/\btraded?\b.* for (?!him\b)/.test(x)) return no('no_field', 'I can say which teams traded him, but not who else was in the deal. Try "Was he traded to the Giants?" No turn used.');
    const l = teamList(x.replace(/^.*?\b(?:to|from|by|for)\b/, ''), catalog); if (l?.teams.length > 1) return no('ambiguous', 'Ask about one team at a time for trades. No turn used.', l.teams.slice(0, 3).map((t) => h.describe({ type: 'move', kind: 'trade', dir: /\bto\b/.test(x) ? 'to' : 'from', team: t, op: 'gte', n: 1 })));
    return no('no_field', 'I can check who traded him, who received him, the year and how many times. Try "Was he traded to the Giants?" or "Was he traded more than once?" No turn used.');
  }
  return null;
  function pair(g, to, from) { if (!g) return null; const [a, b] = [team(g[to]), team(g[from] ?? g[3] ?? '')]; return a && b && a !== b ? q('trade', 'to', g[to], { from: b }) : null; }
  function back(t) { const g = GENERIC.test(t); const id = g ? undefined : team(t); return g || id ? (catalog.hasMoves ? yes({ type: 'returned', team: id, traded: true }) : gone()) : null; }
  function nth(t) { const k = NTH[t] ?? Number(t.match(/^(\d+)(?:st|nd|rd|th)$/)?.[1]); return k >= 1 && k <= 100 ? k : null; }
  function gone() { return no('no_field', 'This dataset has no transaction history, so trades, signings and the draft can\'t be answered. No turn used.'); }
}
const GENERIC = /^(?:the |a |an |his |any )?(?:former |old |original |same )?(?:team|club|franchise)(?: he (?:had )?(?:left|played for))?$/;
