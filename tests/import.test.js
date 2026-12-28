import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildDataset, parseCsv } from '../scripts/import-lahman.mjs';
import { createCatalog, LEVELS } from '../core/catalog.js';
import { interpret } from '../core/interpreter.js';
import { evaluate } from '../core/evaluator.js';
import { matchName } from '../core/names.js';

// Invented players in the Lahman file layout. They exist only in this test.
const csv = {
  People: '\uFEFFID,playerID,birthYear,birthMonth,birthDay,birthCountry,debut,finalGame,nameFirst,nameLast,nameGiven,bats,throws,bbrefID\n1,testaa01,1965,7,1,USA,1985-04-10,10/1/1986,Test,Alpha,"Test ""T"" Quincy",B,R,testaa01\n2,testbb01,1840,,,USA,,,Old,Beta,Old,R,,testbb01\n3,testcc01,1990,1,1,D.R.,2025-05-01,,Test,Alpha,Tester,L,L,testcc01\n4,testdd01,1850,,,USA,,,Only,Assoc,Only,R,R,testdd01\n',
  Teams: 'yearID,lgID,teamID,franchID,name,WSWin\n1985,NL,MON,WSN,Montreal Expos,N\n1986,AL,BOS,BOS,Boston Red Sox,Y\n1886,NL,KCN,KCN,Kansas City Cowboys,\n2025,AL,NYA,NYY,New York Yankees,N\n1871,NA,XX1,XXA,Nowhere Nine,\n1901,AL,BLA,NYY,Baltimore Orioles,\n',
  Batting: 'playerID,yearID,stint,teamID,lgID,G,AB,R,H,2B,3B,HR,RBI,SB,BB\ntestaa01,1985,1,MON,NL,100,400,50,120,20,1,30,90,5,40\ntestaa01,1986,1,BOS,AL,90,300,40,80,10,2,9,40,4,30\ntestbb01,1886,1,KCN,NL,50,200,20,50,5,1,1,,,\ntestcc01,2025,1,NYA,AL,10,30,1,6,1,0,0,2,0,3\ntestdd01,1871,1,XX1,NA,20,80,9,20,1,1,0,5,1,1\n',
  Pitching: 'playerID,yearID,stint,teamID,lgID,W,L,G,CG,SHO,SV,IPouts,ER,SO\ntestcc01,2025,1,NYA,AL,1,0,1,0,0,0,9,1,2\n',
  Appearances: 'yearID,teamID,lgID,playerID,G_all,G_p,G_c,G_1b,G_2b,G_3b,G_ss,G_lf,G_cf,G_rf,G_of,G_dh\n1985,MON,NL,testaa01,100,0,0,0,0,0,100,0,0,0,0,0\n1986,BOS,AL,testaa01,90,0,0,0,0,0,90,0,0,0,0,0\n1886,KCN,NL,testbb01,50,0,0,0,0,0,0,0,0,0,50,0\n2025,NYA,AL,testcc01,11,1,0,10,0,0,0,0,0,0,0,0\n',
  AwardsPlayers: 'playerID,awardID,yearID,lgID\ntestaa01,Gold Glove,1985,NL\n', AllstarFull: 'playerID,yearID\ntestaa01,1985\n', HallOfFame: 'playerID,yearID,inducted,category\ntestaa01,2000,Y,Player\n',
  BattingPost: 'yearID,round,playerID,teamID,lgID,G,HR\n', PitchingPost: 'playerID,yearID,round,teamID,lgID,G\n',
};
const teams = JSON.parse(readFileSync(new URL('../data/teams.json', import.meta.url)));
const d = buildDataset({ table: (n) => (csv[n] ? parseCsv(csv[n]) : null), teams, register: new Map([['testaa01', 999]]) });
const cat = createCatalog({ dataset: d, teams, difficulty: { 'mlb-999': 'easy' } });
const at = (id) => d.players.find((p) => p.id === `lah-${id}`);
const a = (q, id) => { const r = interpret(q, cat); assert.ok(r.ok, `${q}: ${r.message}`); return evaluate(r.query, at(id), cat); };

test('Lahman import: teams, seasons, gaps and difficulty', () => {
  assert.equal(d.players.length, 3); assert.equal(at('testdd01'), undefined); // National Association only
  assert.equal(a('Did he play for the Expos?', 'testaa01'), 'yes'); assert.equal(a('Did he play for the Nationals?', 'testaa01'), 'no');
  assert.equal(a('Did he play for the Kansas City Cowboys?', 'testbb01'), 'yes'); assert.equal(a('Did he play in the National League?', 'testbb01'), 'yes');
  assert.equal(a('Did he hit 30 home runs in a season?', 'testaa01'), 'yes'); assert.equal(a('Did he hit 3 triples in his career?', 'testaa01'), 'yes'); assert.equal(a('Was he a switch hitter?', 'testaa01'), 'yes');
  assert.equal(a('Did he steal 20 bases in his career?', 'testbb01'), 'unknown'); assert.equal(a('Was he an outfielder?', 'testbb01'), 'yes'); assert.equal(a('Did he ever play left field?', 'testbb01'), 'unknown'); assert.equal(a('Did he throw left-handed?', 'testbb01'), 'unknown');
  assert.equal(a('Did he win a World Series?', 'testaa01'), 'unknown'); // on the champion's roster, no postseason game
  assert.equal(a('Did he win a Gold Glove?', 'testcc01'), 'unknown'); // award file stops before his season
  assert.equal(a('Does he play for the Yankees?', 'testcc01'), 'unknown'); assert.equal(a('Is he still active?', 'testaa01'), 'no');
  assert.equal(a('Did he win a Gold Glove with the Expos?', 'testaa01'), 'yes'); assert.equal(a('Did he win a Gold Glove with the Yankees?', 'testaa01'), 'no'); assert.equal(a('Did he win a Gold Glove with the Red Sox?', 'testaa01'), 'unknown'); assert.equal(at('testaa01').awardLeagues.GG[1985], 'NL');
  assert.equal(a('Did he play most of his career with the Expos?', 'testaa01'), 'yes'); assert.equal(a('Did he play in the NL East?', 'testaa01'), 'yes'); assert.equal(a('Does he currently play in the American League?', 'testcc01'), 'unknown'); assert.equal(a('Does he currently play in the American League?', 'testaa01'), 'inapplicable');
  assert.equal(cat.level(at('testaa01')), 'easy'); assert.ok(cat.players.every((p) => LEVELS.includes(cat.level(p)) && !('difficulty' in p))); // set by hand, and worked out
  assert.equal(matchName('Test Alpha', cat).status, 'ambiguous'); assert.equal(matchName('Test Alpha Jr. (1985)', cat).id, 'lah-testaa01');
});

test('Lahman import: ages, order of clubs, league leaders and feats', () => {
  assert.equal(at('testaa01').born, '1965-07-01'); assert.equal(at('testaa01').finalDate, '1986-10-01'); assert.equal(at('testbb01').born, null);
  assert.equal(a('Did he debut before turning 20?', 'testaa01'), 'yes'); assert.equal(a('Did he play after turning 21?', 'testaa01'), 'yes'); assert.equal(a('Did he play after turning 22?', 'testaa01'), 'no'); assert.equal(a('Did he play after turning 40?', 'testbb01'), 'unknown');
  assert.equal(at('testaa01').debutTeam, 'mlb-120'); assert.equal(at('testaa01').finalTeam, 'mlb-111'); assert.equal(a('Did he finish his career with his original team?', 'testaa01'), 'no');
  assert.equal(a('Did he lead his league in home runs?', 'testaa01'), 'yes'); assert.equal(a('Did he lead his league in RBI?', 'testbb01'), 'unknown'); // his league's totals are blank that year
  assert.equal(a('Did he pitch in the World Series?', 'testcc01'), 'no'); assert.equal(interpret('Did he win a batting title?', cat).code, 'no_field'); assert.equal(interpret('Did he throw a no-hitter?', cat).code, 'no_field'); assert.equal(interpret('Did he throw a perfect game?', cat).code, 'no_field');
  const build = (PG) => buildDataset({ table: (n) => (csv[n] ? parseCsv(csv[n]) : null), teams, feats: { PG, HR4: [], TCB: [], TCP: [] } });
  assert.deepEqual(build(['Test Alpha|2025', 'Later Person|2030']).meta.feats, ['PG', 'HR4', 'TCB', 'TCP']); assert.deepEqual(build(['Test Alpha|2025']).players.find((p) => p.id === 'lah-testcc01').feats.PG, [2025]);
  const missing = build(['Nobody Known|1985']); assert.ok(!missing.meta.feats.includes('PG')); assert.deepEqual(missing.unmatched, ['Nobody Known 1985']); // an unmatched name closes the topic instead of turning into No
  assert.equal(matchName('Tst Alpha', cat).status, 'suggest'); assert.deepEqual(matchName('Tst Alpha', cat).options, ['Test Alpha']);
});

