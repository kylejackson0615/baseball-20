// Real players with answers known independently of this app.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cat, answer, who } from './helpers.js';
import { evaluate } from '../core/evaluator.js';
import { interpret } from '../core/interpreter.js';

const is = (table) => { for (const [q, yes, no = [], other = {}] of table) { for (const n of yes) assert.equal(answer(q, n), 'yes', `${q} / ${n}`); for (const n of no) assert.equal(answer(q, n), 'no', `${q} / ${n}`); for (const [n, v] of Object.entries(other)) assert.equal(answer(q, n), v, `${q} / ${n}`); } };

test('one league, both leagues, and switching', () => {
  is([['Did he only play in the American League?', ['Derek Jeter', 'Mike Trout', 'Rod Carew', 'Walter Johnson', 'Mariano Rivera'], ['Babe Ruth', 'Shohei Ohtani', 'Ken Griffey Jr.', 'Nolan Ryan', 'Tony Gwynn']],
    ['Did he only play in the National League?', ['Tony Gwynn', 'Sandy Koufax', 'Bob Gibson', 'Honus Wagner'], ['Hank Aaron', 'Willie Mays', 'Jackie Robinson', 'Derek Jeter']],
    ['Did he play in both leagues?', ['Babe Ruth', 'Hank Aaron', 'Shohei Ohtani', 'Ichiro Suzuki', 'CC Sabathia', 'Cy Young'], ['Willie Mays', 'Jackie Robinson', 'Pete Browning', 'Derek Jeter']],
    ['Did he spend his entire career in one league?', ['Derek Jeter', 'Tony Gwynn'], ['Willie Mays', 'Randy Johnson']],
    ['Did he switch leagues during his career?', ['Randy Johnson', 'Willie Mays'], ['Félix Hernández']],
    ['Did he play more games in the American League than the National League?', ['Ken Griffey Jr.', 'Babe Ruth', 'Shohei Ohtani'], ['Hank Aaron', 'Bobby Abreu', 'Tony Gwynn']],
    ['Did he play most of his career in the National League?', ['Hank Aaron', 'Bobby Abreu', 'Willie Mays', 'Jackie Robinson'], ['Kenny Lofton', 'Nolan Ryan']]]);
});

test('one franchise, several, most and more than half', () => {
  is([['Did he only play for the Yankees?', ['Derek Jeter', 'Mariano Rivera'], ['Babe Ruth', 'CC Sabathia']],
    ['Did he play for only one team?', ['Tony Gwynn', 'Sandy Koufax', 'Walter Johnson', 'Bob Gibson', 'Al Rosen'], ['Willie Mays', 'Hank Aaron']], // Koufax: Brooklyn and Los Angeles are one franchise
    ['Did he play for exactly three franchises?', ['Babe Ruth', 'Ken Griffey Jr.', 'Ichiro Suzuki', 'CC Sabathia'], ['Hank Aaron', 'Randy Johnson']],
    ['Did he play for both the Yankees and Red Sox?', ['Babe Ruth'], ['Cy Young', 'Derek Jeter']],
    ['Did he play for the Mariners and the Marlins?', ['Ichiro Suzuki'], ['Randy Johnson']],
    // Most of any team, yet under half his games: Johnson with Seattle. Eckersley pitched 525 of 1,071 games for Oakland, but the source
    // lacks his other appearances in most American League seasons, so "more than half" is too close to settle.
    ['Did he play more games for the Athletics than any other team?', ['Dennis Eckersley']], ['Did he play more than half his career games for the Athletics?', [], ['Derek Jeter'], { 'Dennis Eckersley': 'unknown' }],
    ['Did he play most of his career with the Mariners?', ['Randy Johnson', 'Ken Griffey Jr.', 'Ichiro Suzuki']], ['Did he play the majority of his games for the Mariners?', ['Ken Griffey Jr.', 'Ichiro Suzuki'], ['Randy Johnson']],
    ['Did he play more than half his career games for the Braves?', ['Hank Aaron'], ['Babe Ruth']], // Milwaukee and Atlanta together
    ['Did he play more seasons for the Angels than any other team?', ['Mike Trout', 'Shohei Ohtani'], ['Nolan Ryan']], // Ryan: 8 with the Angels, 9 with Houston
    ['Did he play more seasons for the Angels than the Rangers?', ['Nolan Ryan']],
    ['Was his debut team also the team he played the most games for?', ['Derek Jeter', 'Hank Aaron', 'Rod Carew'], ['Babe Ruth', 'Nolan Ryan', 'Kenny Lofton', 'Bobby Abreu', 'Randy Johnson']],
    ['Did he debut with the Yankees?', ['Derek Jeter', 'Mariano Rivera'], ['Babe Ruth', 'Bobby Abreu']], ['Did he debut with the Expos?', ['Randy Johnson']], ['Did he finish his career with the Mets?', ['Willie Mays'], ['Nolan Ryan'], { 'Mike Trout': 'inapplicable', 'Rick Ankiel': 'unknown' }], // Ankiel's 2013 was split between Houston and the Mets
    ['Did he finish his career with his original franchise?', ['Ichiro Suzuki', 'Ken Griffey Jr.', 'Derek Jeter', 'Dave Stieb'], ['Babe Ruth', 'Hank Aaron', 'Kenny Lofton'], { 'Mike Trout': 'inapplicable' }]]);
});

test('exactly half is not a majority', () => {
  const half = { ...who('Mike Trout'), batting: [{ y: 2001, t: 'mlb-121', G: 100 }, { y: 2002, t: 'mlb-147', G: 100 }], pitching: [], _years: undefined, _stints: undefined }; // an invented record, used only for the boundary
  const ask = (t, p = half) => evaluate(interpret(t, cat).query, p, cat);
  assert.equal(ask('Did he play more than half his career games for the Mets?'), 'no'); assert.equal(ask('Did he play at least half his career games for the Mets?'), 'yes'); assert.equal(ask('Did he play more games for the Mets than any other team?'), 'no'); assert.equal(ask('Did he play more games for the Mets than the Yankees?'), 'no');
  const over = { ...half, batting: [{ y: 2001, t: 'mlb-121', G: 101 }, { y: 2002, t: 'mlb-147', G: 100 }], _years: undefined, _stints: undefined };
  assert.equal(ask('Did he play more than half his career games for the Mets?', over), 'yes'); assert.equal(ask('Did he play the majority of his games in the National League?', over), 'yes');
  const gap = { ...half, batting: [{ y: 2001, t: 'mlb-121', G: null }, { y: 2002, t: 'mlb-147', G: 100 }], _years: undefined, _stints: undefined };
  assert.equal(ask('Did he play more than half his career games for the Mets?', gap), 'unknown');
});

test('divisions by season, never by today', () => {
  is([['Did he only play in the AL East?', ['Derek Jeter', 'Mariano Rivera'], ['Babe Ruth', 'CC Sabathia', 'Mickey Lolich']],
    ['Did he only play in the NL West?', ['Tony Gwynn'], ['Sandy Koufax', 'Hank Aaron']], // no divisions in Koufax's day
    ['Did he play in multiple divisions?', ['Mark Grace', 'Randy Johnson', 'Ken Griffey Jr.'], ['Tony Gwynn', 'Rod Carew', 'Walter Johnson']], // Grace's Cubs moved from East to Central in 1994
    ['Did he play in both the AL East and NL East?', ['Bobby Abreu', 'Randy Johnson', 'Mickey Lolich'], ['Derek Jeter']], // Lolich: Tigers were AL East, then the Mets
    ['Did he play in both the AL East and the AL Central?', ['Kenny Lofton', 'CC Sabathia'], ['Mickey Lolich']], // Lofton's Indians were AL East until 1993
    ['Did he play most of his career in one division?', ['Derek Jeter', 'Rod Carew', 'Félix Hernández'], ['Willie Mays', 'Walter Johnson']]]);
});

test('awards across leagues, teams and seasons', () => {
  is([['Did he win an MVP while playing for the Angels?', ['Shohei Ohtani', 'Mike Trout'], ['Rod Carew']], ['Did he win a Gold Glove with the Cardinals?', ['Bob Gibson'], []],
    ['Did he win an MVP in both leagues?', ['Shohei Ohtani'], ['Mike Trout', 'Hank Aaron']], ['Did he win a Cy Young in both leagues?', ['Randy Johnson'], ['Bob Gibson', 'CC Sabathia']],
    ['Did he win awards in both leagues?', ['Shohei Ohtani', 'Randy Johnson', 'Adrian Beltré'], ['Derek Jeter', 'Ken Griffey Jr.', 'Willie Mays']],
    ['Did he win the same award in consecutive seasons?', ['Randy Johnson', 'Tony Gwynn', 'Bob Gibson', 'Sandy Koufax'], ['Babe Ruth', 'CC Sabathia']], ['Did he win consecutive MVP awards?', ['Shohei Ohtani'], ['Mike Trout', 'Willie Mays']],
    ['Did he win a World Series with multiple franchises?', ['Babe Ruth', 'Joe Wood'], ['Derek Jeter', 'Sandy Koufax', 'Randy Johnson'], { 'Cap Anson': 'unknown' }],
    ['Did he win a championship with his debut team?', ['Derek Jeter', 'Babe Ruth', 'Nolan Ryan', 'Sandy Koufax'], ['Randy Johnson', 'Shohei Ohtani', 'CC Sabathia', 'Ken Griffey Jr.'], { 'Cap Anson': 'unknown', 'Deacon White': 'unknown' }],
    ['Did he win a championship with a different team than the one he debuted for?', ['Babe Ruth', 'Randy Johnson', 'Shohei Ohtani', 'CC Sabathia', 'Dennis Eckersley'], ['Derek Jeter', 'Nolan Ryan', 'Ken Griffey Jr.']],
    ['Did he win a Rookie of the Year with the Mariners?', ['Ichiro Suzuki'], ['Derek Jeter']]]);
  // One award season split between two clubs: neither club is credited, but the league is still known.
  is([['Was he an All-Star with the Mets in 1972?', [], [], { 'Willie Mays': 'unknown' }], ['Was he an All-Star in the National League in 1972?', ['Willie Mays']]]);
});

test('same-season achievements use one season', () => {
  is([['Did he have 20 wins and 200 strikeouts in the same season?', ['Sandy Koufax', 'Bob Gibson', 'Randy Johnson', 'Nolan Ryan', 'Mickey Lolich'], ['Dave Stieb', 'CC Sabathia', 'Félix Hernández']], // Sabathia's 21-win and 19-win years fell short on one side
    ['Did he hit 50 home runs in a season without winning MVP that year?', ['Babe Ruth', 'Willie Mays', 'Ken Griffey Jr.'], ['Shohei Ohtani', 'Hank Aaron']], ['Did he win MVP and hit 50 home runs in the same season?', ['Shohei Ohtani', 'Ken Griffey Jr.', 'Willie Mays'], ['Babe Ruth', 'Al Rosen']],
    ['Did he win Rookie of the Year and MVP in the same season?', ['Ichiro Suzuki'], ['Mike Trout', 'Jackie Robinson']], ['Did he bat .300 and hit 40 home runs in the same season?', ['Babe Ruth', 'Hank Aaron', 'Al Rosen'], ['Derek Jeter']]]);
  assert.equal(answer('Did he have 30 home runs in a season?', 'Kenny Lofton'), 'no');
});

test('one statistic against another', () => {
  is([['Did he have more career home runs than doubles?', ['Babe Ruth', 'Hank Aaron', 'Willie Mays', 'Ken Griffey Jr.', 'Shohei Ohtani'], ['Derek Jeter', 'Adrian Beltré', 'Mickey Lolich']], ['Did he have more career wins than losses?', ['Babe Ruth', 'Nolan Ryan', 'Cy Young', 'Mariano Rivera'], ['Jim Abbott', 'Derek Jeter']], ['Did he have a winning record?', ['Félix Hernández'], ['Jim Abbott']]]);
});

test('no-hitters, perfect games, cycles and Triple Crowns', () => {
  is([['Did he throw a no-hitter?', ['Nolan Ryan', 'Jim Abbott', 'Dave Stieb', 'Dennis Eckersley', 'Bob Gibson', 'Walter Johnson', 'Joe Wood'], ['CC Sabathia', 'Mickey Lolich', 'Mariano Rivera', 'Hank Aaron'], { 'Babe Ruth': 'unknown' }], // Ruth walked one batter in 1917 and Shore did the rest
    ['Did he throw at least 7 no-hitters?', ['Nolan Ryan'], ['Sandy Koufax']], ['Did he throw a perfect game?', ['Cy Young', 'Sandy Koufax', 'Randy Johnson', 'Félix Hernández'], ['Nolan Ryan', 'Bob Gibson', 'Babe Ruth']],
    ['Did he hit for the cycle?', ['Mike Trout', 'Shohei Ohtani', 'Adrian Beltré', 'Mark Grace', 'Rod Carew', 'Honus Wagner', 'Jackie Robinson'], ['Babe Ruth', 'Willie Mays', 'Derek Jeter', 'Tony Gwynn']], ['Did he hit for the cycle 3 times?', ['Adrian Beltré'], ['Mike Trout']],
    ['Did he hit four home runs in one game?', ['Willie Mays'], ['Babe Ruth', 'Hank Aaron', 'Mike Trout']], ['Did he win the pitching Triple Crown?', ['Sandy Koufax', 'Randy Johnson', 'Walter Johnson', 'Cy Young', 'Old Hoss Radbourn'], ['Nolan Ryan', 'Bob Gibson']], ['Did he win a batting Triple Crown?', [], ['Babe Ruth', 'Willie Mays', 'Hank Aaron', 'Honus Wagner']]]);
});

test('league leaders', () => {
  is([['Did he lead his league in home runs?', ['Babe Ruth', 'Adrian Beltré', 'Al Rosen', 'Ken Griffey Jr.', 'Lip Pike'], ['Derek Jeter', 'Mike Trout', 'Nolan Ryan'], { 'Jackie Robinson': 'unknown' }], ['Did he win a batting title?', ['Tony Gwynn', 'Rod Carew', 'Babe Ruth', 'Jackie Robinson'], ['Derek Jeter', 'Ken Griffey Jr.', 'Shohei Ohtani']], ['Did he win 8 batting titles?', ['Tony Gwynn', 'Honus Wagner'], ['Rod Carew']],
    ['Did he lead his league in stolen bases?', ['Kenny Lofton', 'Mike Trout', 'Willie Mays'], ['Shohei Ohtani', 'Rod Carew'], { 'Cap Anson': 'unknown' }], ['Did he lead his league in strikeouts?', ['Nolan Ryan', 'Mickey Lolich', 'Bob Gibson'], ['CC Sabathia', 'Félix Hernández', 'Derek Jeter'], { 'Shohei Ohtani': 'unknown' }], // that list ends in 2025, and he pitched in 2026
    ['Did he lead the National League in home runs?', ['Shohei Ohtani', 'Adrian Beltré'], ['Ken Griffey Jr.']]]);
});

test('ages, decades and postseason pitching', () => {
  is([['Did he play after turning 40?', ['Nolan Ryan', 'Babe Ruth', 'Rod Carew', 'Ichiro Suzuki', 'Derek Jeter'], ['Walter Johnson', 'Sandy Koufax', 'Adrian Beltré', 'Mark Grace']], // Ruth played at 40 in 1935; Johnson's last game came weeks before his 40th birthday
    ['Did he debut before turning 20?', ['Ken Griffey Jr.', 'Mike Trout', 'Joe Nuxhall', 'Félix Hernández', 'Babe Ruth'], ['Derek Jeter', 'Jackie Robinson', 'Hank Aaron']], ['Did he play in four different decades?', ['Nolan Ryan', 'Ken Griffey Jr.'], ['Hank Aaron', 'Mickey Lolich']],
    ['Did he pitch in the World Series?', ['Babe Ruth', 'Mariano Rivera', 'Shohei Ohtani', 'Kevin Appier', 'Nolan Ryan'], ['Félix Hernández', 'Derek Jeter', 'Jim Abbott'], { 'Old Hoss Radbourn': 'unknown' }], ['Did he pitch in the postseason?', ['Dave Stieb', 'Rick Ankiel'], ['Joe Nuxhall']],
    ['Did he hit a home run in the World Series?', ['Bob Gibson', 'Mickey Lolich', 'Babe Ruth', 'Mark Grace'], ['Willie Mays', 'Mike Trout']], ['Did he play in the World Series?', ['Kevin Appier'], ['Dave Stieb']]]);
});

test('shutouts, complete games and threshold edges', () => {
  is([['Did he throw at least 10 shutouts in a season?', ['Sandy Koufax', 'Bob Gibson', 'Walter Johnson', 'Cy Young', 'Joe Wood', 'Old Hoss Radbourn'], ['Nolan Ryan', 'Randy Johnson', 'Hank Aaron'], { 'Cap Anson': 'unknown' }], ['Did he throw at least 13 shutouts in a season?', ['Bob Gibson'], ['Sandy Koufax']], ['Did he throw 14 shutouts in a season?', [], ['Bob Gibson']], ['Did he throw 100 shutouts in his career?', ['Walter Johnson'], ['Cy Young']],
    ['Did he hit at least 755 home runs?', ['Hank Aaron']], ['Did he hit more than 755 home runs?', [], ['Hank Aaron']], ['Did he record 300 wins?', ['Randy Johnson', 'Nolan Ryan', 'Cy Young'], ['CC Sabathia']], ['Did he have exactly 60 home runs in a season?', ['Babe Ruth'], ['Shohei Ohtani']], ['Did he have at least 40 home runs in his career?', ['Hank Aaron']], ['Did he hit 50 home runs in a season?', [], ['Hank Aaron']]]);
});

test('retired players and free agents have no current league', () => {
  is([['Did he currently play in the AL West?', ['Mike Trout'], ['Shohei Ohtani'], { 'Derek Jeter': 'inapplicable', 'Andrew McCutchen': 'inapplicable' }], ['Is he currently an active MLB player?', ['Mike Trout', 'Andrew McCutchen'], ['Derek Jeter']]]);
});
