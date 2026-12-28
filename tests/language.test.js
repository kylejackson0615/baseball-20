import test from 'node:test';
import assert from 'node:assert/strict';
import { cat, parse, answer } from './helpers.js';
import { describe } from '../core/describe.js';
import { interpret, validateQuery } from '../core/interpreter.js';

const q = (t) => { const r = parse(t); assert.ok(r.ok, `${t} -> ${r.code}: ${r.message} ${r.suggestions ?? ''}`); return r.query; };
const same = (...list) => { const first = q(list[0]); for (const t of list.slice(1)) assert.deepEqual(q(t), first, t); };
const rejects = (t, code) => { const r = parse(t); assert.equal(r.ok, false, `${t} was read as ${JSON.stringify(r.query)}`); assert.equal(r.code, code, `${t}: ${r.code} ${r.message}`); return r; };

// A slip is never answered: it is offered back once, corrected, and the corrected question reads cleanly.
const asks = (typed, meant) => { const r = rejects(typed, 'confirm'); assert.equal(r.suggestions.length, 1, `${typed}: ${r.suggestions}`); assert.equal(r.message, `Did you mean: “${r.suggestions[0]}” No turn used yet.`); assert.deepEqual(q(r.suggestions[0]), q(meant), typed); };

test('typing mistakes in plain words are offered back corrected, and other spellings are just read', () => {
  for (const [typed, meant] of [['ishe a pitcher', 'Is he a pitcher?'], ['Did he evr play for the Yankees?', 'Did he ever play for the Yankees?'], ['Has he evr won an MVP?', 'Has he ever won an MVP?'], ['Did he plau in the 2010s?', 'Did he play in the 2010s?'],
    ['didhe play for the redsox', 'Did he play for the Red Sox?'], ['di dhe play for the Mets', 'Did he play for the Mets?'], ['Did he hit 500 hoem runs?', 'Did he hit 500 home runs?'],
    ['Did he play in teh NL?', 'Did he play in the NL?'], ['did he win n mvp', 'Did he win an MVP?'], ['Has he been on more then 3 teams?', 'Has he been on more than 3 teams?']]) asks(typed, meant);
  same('Was he a left-handed hitter?', 'Was he a lefthanded hitter?'); same('Did he hit 500 home runs?', 'did he hit 500 homeruns');
});

test('misspelled teams, awards and positions are asked first; two readings give a choice', () => {
  for (const [typed, meant] of [['Did he play for the Yankes?', 'Did he ever play for the Yankees?'], ['yankes?', 'Did he ever play for the Yankees?'], ['Was he on the Dimondbacks?', 'Did he ever play for the Diamondbacks?'], ['Did he play for the Los Angelas Dodgers?', 'Did he ever play for the Los Angeles Dodgers?'], ['Phillys?', 'Did he ever play for the Phillies?'],
    ['Did he win a silver sluger?', 'Did he win a Silver Slugger?'], ['pitchr', 'Is he a pitcher?'], ['Was he a shorstop?', 'Is he a shortstop?'], ['Did he play in the Amercan Leage?', 'Did he ever play in the American League?'], ['Did he pay for the Yankees?', 'Did he ever play for the Yankees?'], ['Did he play for the Dogers?', 'Did he ever play for the Dodgers?'], ['Is he from the Domincan Republic?', 'Was he born in the Dominican Republic?']]) asks(typed, meant);
  for (const [typed, meant] of [['Did he onyl play for the Mets?', 'Did he only play for the Mets?'], ['Did he play for the Jets?', 'Did he play for the Mets?']]) { const r = rejects(typed, 'confirm'); assert.deepEqual(r.suggestions, [meant]); assert.match(r.message, /^Did you mean: “/); q(meant); }
  assert.deepEqual(rejects('Did he play for the Mats?', 'confirm').suggestions.sort(), ['Did he play for the Mets?', 'Did he play for the Nats?']);
});

test('ordinary words are not twisted into baseball questions', () => {
  for (const t of ['Was he black?', 'Was he white?', 'Is he gay?', 'Did he cheat?', 'Did he date a model?', 'Did he like beer?', 'Was he hurt?', 'Did he win gold?', 'Was he fat?', 'Did he play dirty?', 'Did he bunt?', 'Did he wear glasses?', 'Did he play golf?', 'Did he play with Judge?', 'Did he play for Cuba?', 'Did he manage?']) assert.ok(['unsupported', 'no_field'].includes(parse(t).code), `${t} -> ${JSON.stringify(parse(t))}`);
  for (const t of ['Is he the best pitcher?', 'Was he a good hitter?', 'Was he overrated?', 'Best shortstop?']) rejects(t, 'opinion');
  for (const t of ['Is he married?', 'Is he tall?', 'Was he traded?', 'Is he alive?']) rejects(t, 'no_field');
});

test('shorthand is read as the full question', () => {
  for (const [s, full] of [['Pitcher?', 'Is he a pitcher?'], ['Catcher?', 'Was he a catcher?'], ['MVP?', 'Did he win an MVP award?'], ['Cy Young?', 'Did he win a Cy Young Award?'], ['Hall of Fame?', 'Is he in the Baseball Hall of Fame?'], ['Yankees?', 'Did he ever play for the Yankees?'], ['Yankee?', 'Did he ever play for the Yankees?'], ['AL East?', 'Did he ever play in the AL East?'], ['2010s?', 'Did he play during the 2010s?'],
    ['500 HR?', 'Did he hit at least 500 career home runs?'], ['World Series?', 'Did he win a World Series?'], ['American League only?', 'Did he only play in the American League?'], ['Switch hitter?', 'Was he a switch hitter?'], ['3,000 hits?', 'Did he record at least 3,000 career hits?'], ['300 wins?', 'Did he win 300 career games?'], ["3000 K's?", 'Did he record 3,000 strikeouts?'], ['Japan?', 'Was he born in Japan?'], ['1998?', 'Did he play in 1998?'],
    ['No-hitter?', 'Did he throw a no-hitter?'], ['Playoffs?', 'Did he ever appear in the postseason?'], ['10x all star', 'Was he an All-Star at least 10 times?'], ['one team?', 'Did he play for only one team?'], ['retired?', 'Is he retired?'], ['Lefty hitter?', 'Did he bat left-handed?'], ['yankees in the 90s', 'Did he play for the Yankees in the 1990s?']]) {
    same(full, s); assert.equal(parse(s).read, describe(q(full), cat), s);
  }
  assert.equal(parse('Is he a pitcher?').read, undefined);
});

test('ambiguous shorthand asks, and every choice offered works', () => {
  for (const t of ['Lefty?', 'Righty?', 'SS?', 'Triple Crown?', '40 HR?', '.300?', '20 wins?', '1900s?', 'Southpaw?', 'LHP?', 'Did he play in his 20s?', 'Did he debut in his 30s?']) { const r = rejects(t, 'ambiguous'); assert.ok(r.suggestions.length, t); for (const s of r.suggestions) q(s); }
  assert.deepEqual(parse('Lefty?').suggestions, ['Did he bat left-handed?', 'Did he throw left-handed?']);
  for (const t of ['West?', 'home runs?', 'wins?']) rejects(t, 'ambiguous');
  for (const t of ['Derek Jeter?', 'Is he Albert Pujols?']) rejects(t, 'use_guess');
});

test('different wording gives one query', () => {
  same('Did he ever play for the Yankees?', 'Was he a Yankee?', "Did he play for New York's Yankees?", 'Yankees?', 'Did he spend any time with the Yankees?', 'Was he ever a New York Yankee?', 'Did he play for the New York Yankees?');
  same('Did he only play in the National League?', 'Did he spend his whole career in the National League?', 'National League only?', 'Did he play exclusively in the NL?', 'Did he play his entire career in the NL?');
  same('Did he play in both leagues?', 'Did he play in the AL and the NL?', 'Did he play in both the American and National Leagues?');
  same('Did he play for only one team?', 'Did he spend his entire career with one team?', 'Did he only play for one franchise?');
  same('Did he play for multiple teams?', 'Did he play for at least 2 teams?', 'Did he change teams?', 'Did he play for two or more teams?');
  same('Did he play for both the Yankees and Red Sox?', 'Did he play for the Red Sox and the Yankees?', 'Yankees and Red Sox?');
  same('Did he play more games for the Cubs than any other team?', 'Did he play most of his career with the Cubs?', 'Did he play the most games for the Cubs?', 'Was he primarily a Cub?');
  same('Did he play more than half his career games for the Dodgers?', 'Did he play the majority of his games for the Dodgers?', 'Did he spend over half his career with the Dodgers?', 'Did he play more than 50% of his career games for the Dodgers?');
  same('Did he have 20 wins and 200 strikeouts in the same season?', 'Did he win 20 games and strike out 200 batters in the same season?', 'Did he record 200 strikeouts and 20 wins in a season?');
  same('Did he have a 30-30 season?', 'Did he hit 30 home runs and steal 30 bases in the same season?');
  same('Did he win the same award in consecutive seasons?', 'Did he win back-to-back awards?', 'Did he win the same award two years in a row?');
  same('Did he play after turning 40?', 'Did he play in his 40s?', 'Did he play past 40?');
});

test('close meanings stay apart', () => {
  const all = ['Did he ever play for the Dodgers?', 'Did he only play for the Dodgers?', 'Did he play more games for the Dodgers than any other team?', 'Did he play more than half his career games for the Dodgers?', 'Did he play at least half his career games for the Dodgers?', 'Did he play the most seasons for the Dodgers?', 'Does he currently play for the Dodgers?', 'Did he play for the Brooklyn Dodgers?',
    'Did he hit at least 40 home runs in a season?', 'Did he hit more than 40 home runs in a season?', 'Did he hit at least 40 home runs in his career?', 'Did he hit exactly 40 home runs in a season?', 'Is he a shortstop?', 'Did he ever play shortstop?', 'Was he primarily a shortstop?',
    'Did he win an MVP award?', 'Did he win an MVP award with the Dodgers?', 'Did he win an MVP in the National League?', 'Did he win two MVP awards?', 'Did he win consecutive MVP awards?', 'Did he win an MVP in both leagues?', 'Did he win a World Series?', 'Did he play in a World Series?', 'Did he pitch in the World Series?', 'Did he win World Series MVP?'];
  assert.equal(new Set(all.map((t) => JSON.stringify(q(t)))).size, all.length);
  for (const [t, f] of [['Did he currently play in the AL Central?', 'current'], ['Did he only play in the AL East?', 'only']]) assert.equal(q(t)[f], true, t);
});

test('every query reads back as a plain question with the same meaning', () => {
  const when = [undefined, { from: 1990, to: 1999 }, { from: 1998, to: 1998 }, { from: 1800, to: 1949 }, { from: 2001, to: 9999 }, { from: 1961, to: 1975 }, { from: 1900, to: 1909 }]; const cmp = [['gte', 1], ['gte', 2], ['gt', 3], ['eq', 2], ['lte', 4], ['lt', 5]]; const list = [];
  for (const w of when) {
    for (const team of ['yankees', 'brooklyn dodgers', 'new york', 'st louis cardinals', 'athletics']) list.push({ type: 'team', team, when: w }, { type: 'mostTeam', team, when: w });
    for (const p of [{ league: 'AL' }, { league: 'NL', division: 'West' }, { league: 'Negro Leagues' }]) list.push({ type: 'league', ...p, when: w }, { type: 'league', ...p, only: true, when: w });
    for (const s of [{}, { team: 'yankees' }, { league: 'AL' }, { team: 'mets', league: 'NL' }]) { for (const role of ['SP', 'RP']) for (const mode of ['is', 'ever', 'primary', 'only']) list.push({ type: 'pitchRole', role, mode, ...s, when: w }); list.push({ type: 'roleBoth', ...s, when: w }); for (const mode of ['full', 'start']) list.push({ type: 'dh', mode, ...s, when: w }); if (w || s.team || s.league) for (const mode of ['is', 'ever', 'primary']) list.push({ type: 'dh', mode, ...s, when: w }); }
    list.push({ type: 'postseason', series: 'any', when: w }, { type: 'postseason', series: 'WS', when: w }, { type: 'postseasonHR', op: 'gte', n: 1, when: w }, { type: 'award', award: 'ANY', op: 'gte', n: 1, when: w });
    if (w) list.push({ type: 'played', when: w }, { type: 'debut', when: w }, { type: 'lastYear', when: w });
  }
  for (const [op, n] of cmp) {
    for (const award of ['MVP', 'CY', 'ROY', 'GG', 'SS', 'AS', 'WS', 'WSMVP', 'ANY']) list.push({ type: 'award', award, op, n }, { type: 'award', award, op, n, team: 'angels' }, { type: 'award', award, op, n, league: 'NL', division: 'East' });
    for (const stat of ['HR', 'H', 'RBI', 'SB', 'W', 'L', 'SV', 'SO', 'SHO', 'CG', 'IP', '2B', 'R', 'G', 'GS', 'GR']) for (const scope of ['season', 'career']) if (!(stat === 'G' && n === 1)) list.push({ type: 'stat', stat, op, n: n * 7 - 6, scope });
    for (const stat of ['HR', 'AVG', 'SB', 'SO']) list.push({ type: 'led', stat, op, n }, { type: 'led', stat, op, n, league: 'AL' });
    for (const feat of ['PG', 'NOH', 'CYC', 'TCB', 'TCP']) list.push({ type: 'feat', feat, op, n });
    list.push({ type: 'teamCount', op, n }, { type: 'placeCount', kind: 'league', op, n }, { type: 'placeCount', kind: 'division', op, n }, { type: 'decadeCount', op, n }, { type: 'seasons', op, n }, { type: 'wsHR', op, n }, { type: 'postseasonHR', op, n });
    if (n > 1) list.push({ type: 'awardTeams', award: 'WS', op, n });
  }
  for (const scope of ['season', 'career']) list.push({ type: 'stat', stat: 'AVG', op: 'gte', n: 0.3, scope }, { type: 'stat', stat: 'ERA', op: 'lt', n: 3, scope }, { type: 'stat', stat: 'HR', op: 'gte', n: 30, scope, team: 'mets' }, { type: 'compare', a: 'HR', op: 'gt', b: '2B', scope });
  for (const award of ['MVP', 'GG', 'ANY', 'WS', 'AS']) list.push({ type: 'awardRun', award }, ...(award === 'WS' ? [] : [{ type: 'awardBoth', award }]));
  list.push({ type: 'share', op: 'gt', team: 'cubs' }, { type: 'share', op: 'gte', league: 'AL' }, { type: 'share', op: 'gt', league: 'NL', division: 'East' }, { type: 'topShare', kind: 'division' }, { type: 'mostPlace', league: 'NL', unit: 'games' }, { type: 'mostPlace', league: 'AL', division: 'East', unit: 'seasons' }, { type: 'mostTeam', team: 'cubs', unit: 'seasons' },
    { type: 'moreGames', a: { league: 'AL' }, b: { league: 'NL' }, unit: 'games' }, { type: 'moreGames', a: { team: 'cubs' }, b: { team: 'mets' }, unit: 'seasons' }, { type: 'teams', teams: ['mets', 'yankees'] }, { type: 'places', places: [{ league: 'AL', division: 'East' }, { league: 'NL', division: 'East' }] }, { type: 'debutMost' }, { type: 'finishDebut' }, { type: 'endTeam', at: 'debut', team: 'mets' }, { type: 'endTeam', at: 'last', team: 'yankees' }, { type: 'awardTeams', award: 'AS', op: 'gte', n: 2 },
    { type: 'awardDebut', award: 'WS', same: true }, { type: 'awardDebut', award: 'WS', same: false }, { type: 'feat', feat: 'HR4', op: 'gte', n: 1 }, { type: 'age', at: 'last', op: 'gte', n: 40 }, { type: 'age', at: 'debut', op: 'lt', n: 20 }, { type: 'age', at: 'debut', op: 'eq', n: 19 }, { type: 'postPitch', series: 'WS' }, { type: 'postPitch', series: 'any' },
    { type: 'sameSeason', all: [{ stat: 'HR', op: 'gte', n: 50 }], lacks: ['MVP'] }, { type: 'sameSeason', all: [{ stat: 'SO', op: 'gte', n: 200 }, { stat: 'W', op: 'gte', n: 20 }] }, { type: 'team', team: 'mets', current: true }, { type: 'league', league: 'NL', division: 'West', current: true }, { type: 'active', value: true }, { type: 'active', value: false }, { type: 'country', country: 'Japan' }, { type: 'country', country: 'Czech Republic' }, { type: 'country', country: 'U.S. Virgin Islands' }, { type: 'country', country: 'Northern Ireland' }, { type: 'roleShift', from: 'SP', to: 'RP' }, { type: 'roleShift', from: 'RP', to: 'SP' }, { type: 'positions', positions: ['1B', 'DH'] }, { type: 'compare', a: 'GS', op: 'gt', b: 'GR', scope: 'career' }, { type: 'country', country: 'USA', not: true });
  for (const pos of ['P', 'C', '1B', '2B', '3B', 'SS', 'LF', 'CF', 'RF', 'OF', 'IF', 'MIF', 'CIF', 'COF', 'DH']) for (const mode of ['is', 'ever', 'primary']) list.push({ type: 'position', pos, mode });
  for (const hand of ['L', 'R', 'S']) list.push({ type: 'bats', hand }); for (const role of ['twoWay', 'hitter']) list.push({ type: 'role', role });
  const sort = (o) => (Array.isArray(o) ? o.map(sort) : o && typeof o === 'object' ? Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => [k, sort(v)])) : o);
  const bad = [];
  for (const raw of list) { const x = validateQuery(raw, cat); assert.ok(x, JSON.stringify(raw)); const text = describe(x, cat); const back = interpret(text, cat); if (!back.ok || JSON.stringify(sort(back.query)) !== JSON.stringify(sort(x))) bad.push(`${JSON.stringify(x)} -> ${text} -> ${JSON.stringify(back.query ?? back.message)}`); }
  assert.ok(list.length > 500); assert.deepEqual(bad, []);
});

test('the questions a fan would ask are all understood', () => {
  const list = `Did he spend his entire MLB career in one league?|Did he switch leagues during his career?|Did he play more games in the American League than the National League?|Did he play most of his career in the National League?|Did he play for exactly three franchises?|Was his debut team also the team he played the most games for?|Did he finish his career with his original franchise?|Did he play in multiple divisions?|Did he play most of his career in one division?|Did he ever play for a team in the AL Central?|Did he play in both the AL East and NL East?|Was he born outside the United States?|Was he born in the Dominican Republic?|Did he debut before 2000?|Did he play in four different decades?|Did he debut before turning 20?|Did he play at least 15 seasons?|Is he currently an active MLB player?|Did his career begin after 2010?|Did he drive in 100 runs in a season?|Did he hit .300 for his career?|Did he have a 200-hit season?|Did he hit for the cycle?|Did he hit four home runs in one game?|Did he have more career home runs than doubles?|Did he lead his league in home runs?|Did he hit 50 home runs in a season without winning MVP that year?|Did he have a career ERA below 3.00?|Did he record 300 saves?|Did he throw a perfect game?|Did he win the pitching Triple Crown?|Did he throw at least 10 shutouts in a season?|Did he have more career wins than losses?|Did he win multiple MVP awards?|Did he win awards in both leagues?|Did he win a World Series with multiple franchises?|Did he hit a postseason home run?|Did he win a championship with his debut team?|Did he win a championship with a different team than the one he debuted for?`;
  for (const t of list.split('|')) q(t);
  assert.equal(answer('Did he win a Cy Young with the Yankees?', 'Randy Johnson'), 'no');
});
