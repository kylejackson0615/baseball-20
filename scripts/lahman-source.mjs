// Copies every table of a Lahman release into the app's own SQLite database, as lahman_<table>, exactly as supplied.
// The game's tables are never touched: they are fingerprinted before and after, inside one transaction.
import { createHash } from 'node:crypto';
import { mkdirSync, openSync, writeSync, closeSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

// Tables in recent releases, to point out any that a download lacks. A table not listed here is imported all the same.
export const EXPECTED = ['AllstarFull', 'Appearances', 'AwardsManagers', 'AwardsPlayers', 'AwardsShareManagers', 'AwardsSharePlayers', 'Batting', 'BattingPost', 'CollegePlaying', 'Fielding', 'FieldingOF', 'FieldingOFsplit', 'FieldingPost', 'HallOfFame', 'HomeGames', 'Managers', 'ManagersHalf', 'Parks', 'People', 'Pitching', 'PitchingPost', 'Salaries', 'Schools', 'SeriesPost', 'Teams', 'TeamsFranchises', 'TeamsHalf'];
// What should identify one row. Used to report repeats, never to drop them.
const KEYS = {
  people: ['playerID'], teams: ['yearID', 'teamID'], teamsfranchises: ['franchID'], teamshalf: ['yearID', 'teamID', 'Half'], batting: ['playerID', 'yearID', 'stint'], pitching: ['playerID', 'yearID', 'stint'],
  fielding: ['playerID', 'yearID', 'stint', 'POS'], fieldingof: ['playerID', 'yearID', 'stint'], fieldingofsplit: ['playerID', 'yearID', 'stint', 'POS'], appearances: ['yearID', 'teamID', 'playerID'], allstarfull: ['playerID', 'yearID', 'gameNum', 'gameID'],
  halloffame: ['playerID', 'yearID', 'votedBy'], managers: ['yearID', 'teamID', 'inseason', 'playerID'], managershalf: ['yearID', 'teamID', 'playerID', 'half'], awardsmanagers: ['playerID', 'awardID', 'yearID', 'lgID'], awardsplayers: ['playerID', 'awardID', 'yearID', 'lgID', 'notes'],
  awardssharemanagers: ['awardID', 'yearID', 'lgID', 'playerID'], awardsshareplayers: ['awardID', 'yearID', 'lgID', 'playerID'], battingpost: ['yearID', 'round', 'playerID', 'teamID'], pitchingpost: ['yearID', 'round', 'playerID', 'teamID'], fieldingpost: ['yearID', 'round', 'playerID', 'teamID', 'POS'],
  seriespost: ['yearID', 'round', 'teamIDwinner', 'teamIDloser'], salaries: ['yearID', 'teamID', 'playerID'], collegeplaying: ['playerID', 'schoolID', 'yearID'], schools: ['schoolID'], parks: ['parkkey'], homegames: ['yearkey', 'teamkey', 'parkkey'],
};
const low = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
const sha = (x) => createHash('sha256').update(x).digest('hex');
const q = (n) => `"${n.replaceAll('"', '""')}"`;

// Rows of raw fields. A quote only opens a quoted field at its start, so a stray one inside a name can't swallow later rows.
export function parseRows(text) {
  const rows = []; let row = []; let f = ''; let inQ = false; let start = true; const s = text.replace(/^\uFEFF/, '');
  const end = () => { row.push(f); f = ''; start = true; }; const line = () => { end(); if (row.length > 1 || row[0] !== '') rows.push(row); row = []; };
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (inQ) { if (c !== '"') f += c; else if (s[i + 1] === '"') { f += '"'; i++; } else inQ = false; }
    else if (c === '"' && start) { inQ = true; start = false; } else if (c === ',') end(); else if (c === '\n') line(); else if (c === '\r' && (s[i + 1] === '\n' || i === s.length - 1)) continue; else { f += c; start = false; }
  }
  if (inQ) throw new Error('a quoted value is never closed, so its rows can\'t be told apart');
  if (f !== '' || row.length) line();
  return rows;
}
// Some releases are UTF-8, some Windows-1252.
export function decode(buf) { try { return { text: new TextDecoder('utf-8', { fatal: true }).decode(buf), encoding: 'UTF-8' }; } catch { return { text: new TextDecoder('windows-1252').decode(buf), encoding: 'Windows-1252' }; } }

const kind = (v) => { // the narrowest type that gives back exactly what was written
  let t = 'INTEGER'; let any = false;
  for (const x of v) { if (x === '') continue; any = true; if (/^(0|-?[1-9]\d{0,14})$/.test(x)) continue; if (/^-?\d*\.?\d+$/.test(x) && x.length < 16 && String(Number(x)) === x) t = 'REAL'; else return 'TEXT'; }
  return any ? t : 'TEXT';
};

// Reads every file in the download. Nothing is skipped without a reason in `failed` or `other`.
export function readRelease(dir) {
  const tables = new Map(); const failed = []; const other = [];
  for (const rel of readdirSync(dir, { recursive: true }).map(String).sort()) {
    const path = join(dir, rel); if (!statSync(path).isFile()) continue; const name = basename(rel);
    if (/(^|[\\/])(__MACOSX[\\/]|\.)/.test(rel)) { other.push({ file: rel, reason: 'system file' }); continue; }
    if (!/\.csv$/i.test(name)) { other.push({ file: rel, reason: 'not a CSV table' }); continue; }
    const buf = readFileSync(path); const t = { name: name.replace(/\.csv$/i, ''), file: rel, sha256: sha(buf) }; const same = tables.get(low(t.name));
    if (same) { if (same.sha256 === t.sha256) other.push({ file: rel, reason: `identical copy of ${same.file}` }); else failed.push({ table: t.name, file: rel, reason: `differs from ${same.file}, which has the same table name` }); continue; }
    try {
      const { text, encoding } = decode(buf); const [head, ...rows] = parseRows(text); if (!head) throw new Error('the file is empty');
      const seen = new Set(['_line']); t.columns = head.map((h, i) => { let c = h.trim() || `column_${i + 1}`; while (seen.has(c.toLowerCase())) c += '_2'; seen.add(c.toLowerCase()); return { name: c }; });
      const wide = rows.findIndex((r) => r.slice(head.length).some((v) => v !== '')); if (wide >= 0) throw new Error(`data row ${wide + 1} has more values than the header has columns`);
      t.shortRows = 0; for (const r of rows) { if (r.length < head.length) t.shortRows++; while (r.length < head.length) r.push(''); r.length = head.length; }
      t.columns.forEach((c, i) => { c.type = kind((function* () { for (const r of rows) yield r[i]; })()); });
      t.rows = rows; t.encoding = encoding; tables.set(low(t.name), t);
    } catch (e) { failed.push({ table: t.name, file: rel, reason: e.message }); }
  }
  return { tables, failed, other, missing: EXPECTED.filter((n) => !tables.has(low(n)) && !failed.some((f) => low(f.table) === low(n))) };
}
// Releases differ in capitals (HallOfFame says `yearid`), so the common ids are always read under one spelling.
const ID = { playerid: 'playerID', yearid: 'yearID', teamid: 'teamID', lgid: 'lgID', franchid: 'franchID' };
export const asObjects = (t) => t && t.rows.map((r) => Object.fromEntries(t.columns.map((c, i) => [ID[c.name.toLowerCase()] ?? c.name, r[i]])));

// Seasons covered, repeated keys, and links that lead nowhere.
export function inspect(release) {
  const { tables } = release; const at = (t, ...names) => t.columns.findIndex((c) => names.includes(low(c.name))); const out = { tables: [], duplicates: [], relationships: [], seasons: [null, null] };
  const set = (name, ...cols) => { const t = tables.get(name); if (!t) return null; const ix = cols.map((c) => at(t, low(c))); return ix.includes(-1) ? null : new Set(t.rows.map((r) => ix.map((i) => r[i]).join('|'))); };
  const park = tables.get('parks'); const parkCol = park && park.columns.find((c) => ['parkkey', 'parkid', 'id'].includes(low(c.name)) && park.rows.some((r) => /[A-Z]/.test(r[park.columns.indexOf(c)])))?.name;
  const known = { People: set('people', 'playerID'), Teams: set('teams', 'yearID', 'teamID'), TeamsFranchises: set('teamsfranchises', 'franchID'), Schools: set('schools', 'schoolID'), Parks: parkCol ? set('parks', parkCol) : null };
  for (const [key, t] of tables) {
    const y = at(t, 'yearid', 'yearkey'); let first = null; let last = null;
    if (y >= 0) for (const r of t.rows) { const v = Number(r[y]); if (!v) continue; first = first === null || v < first ? v : first; last = last === null || v > last ? v : last; }
    if (['batting', 'pitching', 'appearances', 'teams', 'fielding'].includes(key) && first) out.seasons = [Math.min(out.seasons[0] ?? first, first), Math.max(out.seasons[1] ?? last, last)];
    out.tables.push({ table: t.name, file: t.file, stored: `lahman_${t.name.toLowerCase()}`, columns: t.columns, sourceRows: t.rows.length, seasons: [first, last], encoding: t.encoding, shortRows: t.shortRows });
    const cols = (KEYS[key] ?? []).map((k) => at(t, low(k))).filter((i) => i >= 0); const count = (f) => { const m = new Map(); for (const r of t.rows) { const k = f(r); m.set(k, (m.get(k) ?? 0) + 1); } return [...m].filter(([, n]) => n > 1); };
    const whole = count((r) => r.join('\u0001')); if (whole.length) out.duplicates.push({ table: t.name, kind: 'identical rows', count: whole.length, examples: whole.slice(0, 5).map(([k]) => k.split('\u0001').slice(0, 6).join(', ')) });
    const rep = cols.length ? count((r) => cols.map((i) => r[i]).join(', ')) : []; if (rep.length) out.duplicates.push({ table: t.name, kind: `same ${cols.map((i) => t.columns[i].name).join(' + ')}`, count: rep.length, examples: rep.slice(0, 5).map(([k]) => k) });
    const link = (to, label, ix, extra) => {
      if (!known[to] || ix.includes(-1) || low(to) === key) return; const lost = new Map(); let blank = 0;
      for (const r of t.rows) { const v = ix.map((i) => r[i]); if (v.includes('')) { blank++; continue; } const k = v.join('|'); if (!known[to].has(k)) lost.set(k, (lost.get(k) ?? 0) + 1); }
      out.relationships.push({ from: t.name, column: label, to, blank, unmatchedIds: lost.size, unmatchedRows: [...lost.values()].reduce((a, b) => a + b, 0), examples: [...lost.keys()].slice(0, 5), ...extra });
    };
    link('People', 'playerID', [at(t, 'playerid')]); link('TeamsFranchises', 'franchID', [at(t, 'franchid')]); link('Schools', 'schoolID', [at(t, 'schoolid')]); link('Parks', 'park', [at(t, 'parkkey')]);
    for (const c of ['teamid', 'teamidwinner', 'teamidloser', 'teamkey']) if (at(t, c) >= 0) link('Teams', `year + ${t.columns[at(t, c)].name}`, [y, at(t, c)]);
  }
  return out;
}

const appTables = (db) => db.prepare("select name from sqlite_master where type = 'table' and name not like 'lahman\\_%' escape '\\' and name not like 'sqlite\\_%' escape '\\' order by name").all().map((r) => r.name);
const fingerprint = (db) => Object.fromEntries(appTables(db).map((n) => { const h = createHash('sha256'); let rows = 0; for (const r of db.prepare(`select * from ${q(n)} order by rowid`).iterate()) { h.update(JSON.stringify(r)); rows++; } return [n, { rows, sha256: h.digest('hex') }]; }));

// Replaces the lahman_ tables in one transaction, reads every value back, and undoes everything if anything differs.
export function storeRelease(file, release, info = inspect(release)) {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file, { timeout: 15000 }); let open = false;
  try {
    db.exec('begin immediate'); open = true; const before = fingerprint(db); const now = new Date().toISOString();
    db.exec('create table if not exists lahman_tables ("table" text primary key, stored text not null, file text, sha256 text, columns text, rows integer, first_season integer, last_season integer, imported_at text)');
    const had = new Map(db.prepare('select "table", stored, sha256 from lahman_tables').all().map((r) => [r.stored, r])); const result = [];
    for (const m of info.tables) {
      const t = release.tables.get(low(m.table)); const n = q(m.stored); if (m.stored === 'lahman_tables' || m.stored === 'lahman_player_map') throw new Error(`${m.table}: the name is reserved`);
      db.exec(`drop table if exists ${n}; create table ${n} (_line integer primary key, ${t.columns.map((c) => `${q(c.name)} ${c.type}`).join(', ')})`);
      const put = db.prepare(`insert into ${n} values (?${', ?'.repeat(t.columns.length)})`);
      t.rows.forEach((r, i) => put.run(i + 1, ...r.map((v, j) => (v === '' ? null : t.columns[j].type === 'TEXT' ? v : Number(v)))));
      let i = 0; for (const r of db.prepare(`select * from ${n} order by _line`).iterate()) { const src = t.rows[i++]; const bad = t.columns.findIndex((c, j) => String(r[c.name] ?? '') !== src?.[j]); if (bad >= 0) throw new Error(`${m.table} row ${i}, ${t.columns[bad].name}: stored ${r[t.columns[bad].name]}, source ${src?.[bad]}`); }
      const rows = db.prepare(`select count(*) n from ${n}`).get().n; if (rows !== t.rows.length || i !== rows) throw new Error(`${m.table}: ${t.rows.length} rows in the file, ${rows} stored`);
      for (const c of t.columns) if (['playerid', 'yearid', 'teamid', 'franchid'].includes(low(c.name))) db.exec(`create index ${q(`${m.stored}_${low(c.name)}`)} on ${n} (${q(c.name)})`);
      db.prepare('insert or replace into lahman_tables values (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(t.name, m.stored, t.file, t.sha256, JSON.stringify(t.columns), rows, ...m.seasons, now);
      result.push({ ...m, importedRows: rows, status: !had.has(m.stored) ? 'new' : had.get(m.stored).sha256 === t.sha256 ? 'same as before' : 'updated' }); had.delete(m.stored);
    }
    const after = fingerprint(db); if (JSON.stringify(before) !== JSON.stringify(after)) throw new Error('the game\'s own tables changed');
    db.exec('commit'); open = false;
    return { tables: result, keptFromEarlierRelease: [...had.values()].map((r) => r.table), appTables: Object.entries(after).map(([name, v]) => ({ name, rows: v.rows, unchanged: before[name].sha256 === v.sha256 })) };
  } catch (e) { if (open) db.exec('rollback'); throw e; } finally { db.close(); }
}

// Which app player each Lahman person is. Everyone in People gets one row.
export function storeMap(file, rows) {
  const db = new DatabaseSync(file, { timeout: 15000 });
  try { db.exec('begin immediate; drop table if exists lahman_player_map; create table lahman_player_map ("playerID" text primary key, app_id text, status text not null, reason text)'); const put = db.prepare('insert into lahman_player_map values (?, ?, ?, ?)'); for (const r of rows) put.run(r.playerID, r.appId, r.status, r.reason); db.exec('commit'); }
  catch (e) { if (db.isTransaction) db.exec('rollback'); throw e; } finally { db.close(); }
}

// The same tables as one SQL file for Postgres or Supabase, in their own `lahman` schema. Load it with psql.
export function writePostgres(path, release, map = []) {
  const fd = openSync(path, 'w'); const cell = (v) => (v === '' || v == null ? '' : `"${String(v).replaceAll('"', '""')}"`); let buf = ''; const out = (s) => { buf += s; if (buf.length > 1 << 20) { writeSync(fd, buf); buf = ''; } };
  const add = (name, cols, rows) => { const n = `lahman.${q(name)}`; out(`drop table if exists ${n};\ncreate table ${n} (_line integer primary key, ${cols.map((c) => `${q(c.name)} ${{ INTEGER: 'bigint', REAL: 'numeric', TEXT: 'text' }[c.type]}`).join(', ')});\ncopy ${n} from stdin with (format csv);\n`); rows.forEach((r, i) => out(`${i + 1},${r.map(cell).join(',')}\n`)); out(`\\.\ndo $$ begin if (select count(*) from ${n}) <> ${rows.length} then raise exception '${name.replaceAll("'", "''")}: row count differs'; end if; end $$;\n`); };
  out('-- Load with: psql "$DATABASE_URL" -f <this file>. Safe to run again. Only the lahman schema is touched.\n\\set ON_ERROR_STOP on\nset client_encoding = \'UTF8\';\nbegin;\ncreate schema if not exists lahman;\n');
  for (const t of release.tables.values()) add(t.name, t.columns, t.rows);
  add('player_map', ['playerID', 'app_id', 'status', 'reason'].map((name) => ({ name, type: 'TEXT' })), map.map((r) => [r.playerID, r.appId, r.status, r.reason]));
  out('revoke all on schema lahman from public;\ncommit;\n'); writeSync(fd, buf); closeSync(fd);
}
