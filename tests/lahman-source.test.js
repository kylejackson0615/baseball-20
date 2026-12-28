// The all-tables Lahman import, on small files in Lahman's layout. The rows are placeholders, not the real download.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { EXPECTED, inspect, parseRows, readRelease, storeMap, storeRelease, writePostgres } from '../scripts/lahman-source.mjs';
import { sqliteStore } from '../server/store-sqlite.js';

const home = mkdtempSync(join(tmpdir(), 'b20s-')); test.after(() => rmSync(home, { recursive: true, force: true }));
const FILES = {
  People: 'ID,playerID,birthYear,nameFirst,nameLast,nameGiven\n1,aaaaaa01,1934,Ann,"O\'Neil, Jr.","Ann ""Ace"" Lee"\n2,bbbbbb01,,José,Núñez,\n3,mmmmmm01,1900,Skip,Per,Skip\n',
  Teams: 'yearID,lgID,teamID,franchID,name,WSWin\n1871,NA,XX1,XXA,Nowhere Nine,\n2025,AL,BOS,BOS,Boston Red Sox,Y\n', TeamsFranchises: 'franchID,franchName,active,NAassoc\nBOS,Boston Red Sox,Y,\nXXA,Nowhere Nine,NA,\n',
  Batting: 'playerID,yearID,stint,teamID,lgID,G,HR\naaaaaa01,1871,1,XX1,NA,007,\nbbbbbb01,2025,1,BOS,AL,10,2\nzzzzzz01,2025,1,BOS,AL,1,0\n', Pitching: 'playerID,yearID,stint,teamID,lgID,G,ERA\naaaaaa01,1871,1,XX1,NA,3,3.50\nbbbbbb01,2025,1,BOS,AL,1,4.5\n',
  Parks: 'ID,parkalias,parkkey,parkname\n1,,BOS07,Fenway Park\n', HomeGames: 'yearkey,leaguekey,teamkey,parkkey,games\n2025,AL,BOS,BOS07,81\n', Schools: 'schoolID,name_full\nabc,A College\n', CollegePlaying: 'playerID,schoolID,yearID\naaaaaa01,abc,1870\naaaaaa01,abc,1870\n',
  SomethingNew: 'when,what\n1,x\n',
};
for (const n of EXPECTED) FILES[n] ??= 'playerID,yearID,teamID\naaaaaa01,2025,BOS\n';
const folder = (files) => { const d = mkdtempSync(join(home, 'in-')); for (const [n, t] of Object.entries(files)) { mkdirSync(join(d, 'core'), { recursive: true }); writeFileSync(join(d, 'core', n.includes('.') ? n : `${n}.csv`), t); } return d; };
const all = (file, sql) => { const db = new DatabaseSync(file, { readOnly: true }); try { return db.prepare(sql).all().map((r) => ({ ...r })); } finally { db.close(); } };

test('every table is imported with its values unchanged, including ones the game does not use', () => {
  const file = join(home, 'a.db'); const rel = readRelease(folder(FILES)); const r = storeRelease(file, rel); assert.equal(r.tables.length, EXPECTED.length + 1); assert.deepEqual(rel.failed, []); assert.deepEqual(rel.missing, []);
  for (const t of r.tables) { assert.equal(t.importedRows, t.sourceRows, t.table); assert.equal(all(file, `select count(*) n from ${t.stored}`)[0].n, parseRows(FILES[t.table]).length - 1, t.table); }
  const p = all(file, 'select * from lahman_people order by _line'); assert.equal(p[0].nameLast, "O'Neil, Jr."); assert.equal(p[0].nameGiven, 'Ann "Ace" Lee'); assert.equal(p[1].nameLast, 'Núñez'); assert.equal(p[1].birthYear, null);
  assert.equal(all(file, 'select lgID from lahman_batting where yearID = 1871')[0].lgID, 'NA'); assert.equal(all(file, 'select G from lahman_batting where _line = 1')[0].G, '007'); assert.deepEqual(all(file, 'select ERA from lahman_pitching order by _line').map((x) => x.ERA), ['3.50', '4.5']); assert.equal(all(file, 'select HR from lahman_batting where _line = 1')[0].HR, null); // blank, not 0
});

test('importing again adds nothing and leaves accounts, games and statistics alone', async () => {
  const file = join(home, 'b.db'); const s = sqliteStore(file); await s.createGame('guest-1', { id: 'g1', playerId: 'mlb-116539', history: [1] }); await s.addResult({ guestId: 'guest-1' }, { gameId: 'g1', won: true, at: 5 }); await s.addResult({ userId: 'user-9' }, { gameId: 'g2', won: false, at: 6 }); s.close();
  const app = () => [all(file, 'select * from games'), all(file, 'select * from results')]; const before = app(); const dir = folder(FILES);
  const one = storeRelease(file, readRelease(dir)); const dump = () => one.tables.map((t) => all(file, `select * from ${t.stored} order by _line`)); const first = dump(); assert.deepEqual(one.appTables, [{ name: 'games', rows: 1, unchanged: true }, { name: 'results', rows: 2, unchanged: true }]);
  const two = storeRelease(file, readRelease(dir)); assert.ok(two.tables.every((t) => t.status === 'same as before')); assert.deepEqual(dump(), first); assert.deepEqual(app(), before); assert.equal(all(file, 'select count(*) n from lahman_tables')[0].n, one.tables.length);
  const again = sqliteStore(file); assert.equal((await again.currentGame('guest-1')).game.playerId, 'mlb-116539'); assert.equal((await again.results({ userId: 'user-9' })).length, 1); again.close();
  // A later release without a table keeps the earlier copy and says so.
  const { Parks, ...less } = FILES; assert.deepEqual(storeRelease(file, readRelease(folder(less))).keptFromEarlierRelease, ['Parks']); assert.equal(all(file, 'select count(*) n from lahman_parks')[0].n, 1);
  storeMap(file, [{ playerID: 'aaaaaa01', appId: 'mlb-1', status: 'matched', reason: 'x' }]); storeMap(file, [{ playerID: 'aaaaaa01', appId: 'mlb-1', status: 'matched', reason: 'x' }]); assert.equal(all(file, 'select * from lahman_player_map').length, 1);
});

test('seasons, repeats and broken links are reported, and no row is dropped for them', () => {
  const i = inspect(readRelease(folder(FILES))); assert.deepEqual(i.seasons, [1871, 2025]);
  assert.deepEqual(i.duplicates.map((d) => [d.table, d.count]), [['CollegePlaying', 1], ['CollegePlaying', 1]]);
  const bad = i.relationships.filter((r) => r.unmatchedIds); assert.deepEqual(bad.map((r) => [r.from, r.to, r.examples]), [['Batting', 'People', ['zzzzzz01']]]); assert.ok(i.relationships.some((r) => r.from === 'HomeGames' && r.to === 'Parks'));
});

test('a file that cannot be read is named with the reason, never skipped quietly', () => {
  const rel = readRelease(folder({ ...FILES, Salaries: 'playerID,salary\n"aaaaaa01,5\n', Schools: 'a,b\n1,2,3\n', 'readme.txt': 'x', Managers: '' })); assert.deepEqual(rel.failed.map((f) => f.table).sort(), ['Managers', 'Salaries', 'Schools']); assert.match(rel.failed.find((f) => f.table === 'Schools').reason, /data row 1 has more values/); assert.equal(rel.other[0].file, join('core', 'readme.txt'));
  const { Parks, ...less } = FILES; assert.deepEqual(readRelease(folder(less)).missing, ['Parks']);
  const latin = folder({}); writeFileSync(join(latin, 'People.csv'), Buffer.from('playerID,nameLast\nx,Nú\xf1ez\n'.replace('ú', '\xfa'), 'latin1')); const t = readRelease(latin).tables.get('people'); assert.equal(t.encoding, 'Windows-1252'); assert.equal(t.rows[0][1], 'Núñez');
  assert.deepEqual(parseRows('a,b\r\n6" tall,"x\ny"\r\n\r\n'), [['a', 'b'], ['6" tall', 'x\ny']]);
});

test('a failed import undoes everything', () => {
  const file = join(home, 'd.db'); storeRelease(file, readRelease(folder(FILES))); const rel = readRelease(folder({ ...FILES, Batting: 'playerID,yearID\nq,1\n' })); rel.tables.get('teams').rows[0][0] = '1871x'; // no longer what its column type holds
  assert.throws(() => storeRelease(file, rel)); assert.equal(all(file, 'select count(*) n from lahman_batting')[0].n, 3); assert.equal(all(file, 'select yearID from lahman_teams')[0].yearID, 1871);
});

test('the Postgres file holds every table in its own schema', () => {
  const path = join(home, 'x.sql'); const rel = readRelease(folder(FILES)); writePostgres(path, rel, [{ playerID: 'a', appId: 'b', status: 'added', reason: '' }]); const sql = readFileSync(path, 'utf8'); assert.equal(sql.match(/create table lahman\./g).length, rel.tables.size + 1); assert.match(sql, /"G" text/); assert.ok(!/public\./.test(sql.replace('from public', '')));
});
