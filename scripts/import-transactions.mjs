// Turns Retrosheet's transactions file into data/master/moves.json, and stores the rows unchanged as retrosheet_transactions in SQLite.
//   node scripts/import-transactions.mjs [data/retrosheet/tran.csv] [--lahman <Lahman CSV folder>] [--data <folder>] [--db <SQLite file>] [--check]
// Players are joined by Retrosheet id (Lahman's People.retroID), never by name. Run it after import-lahman. Safe to run again.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { decode, parseRows } from './lahman-source.mjs';

export const FIELDS = ['primary_date', 'time', 'approximate_indicator', 'secondary_date', 'approximate_indicator_secondary', 'transaction_ID', 'player', 'type', 'from_team', 'from_league', 'to_team', 'to_league', 'draft_type', 'draft_round', 'pick_number', 'info'];
// Retrosheet's codes, grouped into the kinds the game asks about. Every other code that moves a player to a club is 'other'.
const KIND = { T: 'trade', Tp: 'trade', F: 'sign', Fo: 'sign', Fa: 'amateur', Fb: 'amateur', Fg: 'granted', R: 'release', W: 'waiver', Wf: 'waiver', Da: 'draft', Dn: 'draft', D: 'rule5', P: 'purchase', X: 'expansion', Xe: 'expansion', Xm: 'expansion', Xp: 'expansion' };
// A player who refused to report (Tn) or was sent back (Tr) had still been traded: Jackie Robinson to the Giants, Curt Flood to the
// Phillies. The row that takes him back is a return, not another trade.
const BACK = new Set(['Tn', 'Tr']);
// Voided or unclear deals. They count neither for nor against an answer.
const OPEN = { Tv: 'trade', Fv: 'sign', Wv: 'waiver', Wr: 'waiver', Dv: 'draft', Pv: 'purchase', Pr: 'purchase', Dr: 'rule5', Xr: 'expansion', U: 'any', '': 'any' };
export const LAST = 2021; // the file runs to November 2021

export function readTransactions(text) {
  const rows = parseRows(text).map((r) => r.map((v) => v.trim())); const head = !/^\d{8}$/.test(rows[0]?.[0] ?? '');
  if (head && rows[0].slice(0, 16).join() !== FIELDS.join()) throw new Error('the columns are not the ones Retrosheet documents');
  const body = head ? rows.slice(1) : rows; const bad = body.findIndex((r) => r.length !== 16 || !/^\d{8}$/.test(r[0]));
  if (bad >= 0) throw new Error(`row ${bad + 1} does not fit Retrosheet's 16 fields`);
  return body.map((r) => Object.fromEntries(FIELDS.map((f, i) => [f, r[i]])));
}

// people: Lahman People rows. seasons: Lahman Teams rows. players: the game's players.
export function buildMoves({ rows, people, seasons, teamId, players }) {
  const uses = new Map(); for (const p of people) uses.set(p.retroID, (uses.get(p.retroID) ?? 0) + 1); // an id two people share is used for neither
  const byRetro = new Map(people.filter((p) => p.retroID && uses.get(p.retroID) === 1).map((p) => [p.retroID, p.playerID])); const byApp = new Map(players.map((p) => [p.lahmanId ?? p.id.replace(/^lah-/, ''), p]));
  const code = new Map(); for (const s of seasons) { const id = teamId(+s.yearID, s.teamID); if (id && s.teamIDretro) code.set(`${s.yearID}|${s.teamIDretro}`, id); }
  // Winter deals belong to the season on either side. Expansion clubs acted up to three years before their first game.
  const club = (c, y) => (c ? code.get(`${y}|${c}`) ?? code.get(`${y + 1}|${c}`) ?? code.get(`${y - 1}|${c}`) ?? code.get(`${y + 2}|${c}`) ?? code.get(`${y + 3}|${c}`) ?? null : null);
  const report = { rows: rows.length, unknownTypes: {}, otherPeople: 0, notInGame: 0, unknownClubs: {}, players: 0, complete: 0, first: 9999, last: 0 };
  const lists = new Map();
  for (const r of rows) {
    const lid = byRetro.get(r.player); if (!lid) { report.otherPeople++; continue; }
    const p = byApp.get(lid); if (!p) { report.notInGame++; continue; }
    const y = +r.primary_date.slice(0, 4); report.first = Math.min(report.first, y); report.last = Math.max(report.last, y);
    if (!/^[A-Z][a-z]?$|^$/.test(r.type)) { report.unknownTypes[r.type] = (report.unknownTypes[r.type] ?? 0) + 1; r.type = r.type === 'FG' ? 'Fg' : r.type === 'p' ? 'P' : r.type; }
    const from = club(r.from_team, y); const to = club(r.to_team, y);
    for (const [c, id, lg] of [[r.from_team, from, r.from_league], [r.to_team, to, r.to_league]]) if (c && !id && /^[A-Z][A-Z0-9]{2}$/.test(c) && !/^\(/.test(lg)) report.unknownClubs[c] = (report.unknownClubs[c] ?? 0) + 1;
    // Status changes (injured list, demotions, suspensions) are not moves between clubs.
    if (/^[HZ]/.test(r.type)) continue;
    const kind = KIND[r.type]; const m = { d: r.primary_date, k: BACK.has(r.type) ? 'return' : kind ?? 'other', f: from, t: to };
    if (r.approximate_indicator === '@' || r.primary_date.endsWith('0000')) m.a = true; // the year may be off by one
    if (!kind && Object.hasOwn(OPEN, r.type)) { m.k = OPEN[r.type]; m.open = true; }
    if (r.type === 'Dn') m.unsigned = true; if (kind === 'draft' && r.draft_round) { m.r = +r.draft_round; if (r.pick_number) m.n = +r.pick_number; if (r.draft_type) m.x = r.draft_type; }
    if (!lists.has(p.id)) lists.set(p.id, []); lists.get(p.id).push({ m, time: r.time, id: +r.transaction_ID });
  }
  const players2 = {};
  for (const [id, list] of lists) {
    const p = byApp.get(players.find((x) => x.id === id)?.lahmanId ?? id.replace(/^lah-/, ''));
    const moves = list.sort((a, b) => a.m.d.localeCompare(b.m.d) || a.time.localeCompare(b.time) || a.id - b.id).map((x) => x.m);
    // A deal that was later cancelled is left open.
    for (const v of moves) if (v.open && ['trade', 'sign', 'purchase', 'waiver', 'draft', 'rule5'].includes(v.k)) for (const w of moves) if (!w.open && w.k === v.k && w.d <= v.d && +v.d.slice(0, 4) - +w.d.slice(0, 4) <= 1 && (v.f === w.t || v.t === w.t)) w.open = true;
    for (const m of moves) if (m.k === 'return' && !moves.some((w) => w.k === 'trade' && w.d <= m.d && w.t && w.t === m.f)) { m.k = 'trade'; m.open = true; } // no trade on file before it
    const full = complete(p, moves); players2[id] = { full, moves }; report.players++; if (full) report.complete++;
  }
  return { moves: players2, report };
}

// Is his recorded history complete enough for a No? Every club he played for has to be explained by a recorded arrival, in order,
// and no record may be of an unclear kind. Anyone who fails is only ever answered Yes or declined.
function complete(p, moves) {
  if (moves.some((m) => m.k === 'any')) return false;
  // Each club that sent him somewhere has to be the one that had him. If not, a move in between is missing, perhaps a trade to a
  // club he never played for.
  let org = null; for (const m of moves) { if (m.open || m.unsigned) continue; if (m.f && org && m.f !== org) return false; if (m.t) org = m.t; else if (m.k === 'granted' || m.k === 'release') org = null; }
  const rows = [...p.batting, ...p.pitching].filter((r) => r.y <= LAST); if (!rows.length) return false;
  const clubs = [...new Set(rows.map((r) => r.y))].sort((a, b) => a - b).map((y) => [y, new Set(rows.filter((r) => r.y === y).map((r) => r.t))]);
  let prev = null; let since = 0;
  for (const [y, set] of clubs) {
    for (const t of set) if (!prev?.has(t)) { const ok = moves.some((m) => m.t === t && +m.d.slice(0, 4) <= y && (!prev || +m.d.slice(0, 4) >= since)); if (!ok) return false; }
    prev = set; since = y;
  }
  return true;
}

export function storeTransactions(file, rows) {
  mkdirSync(dirname(file), { recursive: true }); const db = new DatabaseSync(file, { timeout: 15000 });
  try {
    db.exec(`begin immediate; drop table if exists retrosheet_transactions; create table retrosheet_transactions (_line integer primary key, ${FIELDS.map((f) => `${f} text`).join(', ')})`);
    const put = db.prepare(`insert into retrosheet_transactions values (?${', ?'.repeat(FIELDS.length)})`); rows.forEach((r, i) => put.run(i + 1, ...FIELDS.map((f) => (r[f] === '' ? null : r[f]))));
    db.exec('create index retrosheet_transactions_player on retrosheet_transactions (player)'); const n = db.prepare('select count(*) n from retrosheet_transactions').get().n; if (n !== rows.length) throw new Error(`${rows.length} rows read, ${n} stored`);
    db.exec('commit'); return n;
  } catch (e) { if (db.isTransaction) db.exec('rollback'); throw e; } finally { db.close(); }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (existsSync('.env')) process.loadEnvFile('.env');
  const args = process.argv.slice(2); const opt = (n) => (args.includes(n) ? args[args.indexOf(n) + 1] : null); const check = args.includes('--check');
  const root = new URL('../data/', import.meta.url); const outDir = opt('--data') ? pathToFileURL(`${resolve(opt('--data'))}/`) : root;
  const file = args.find((a, i) => !a.startsWith('--') && !['--lahman', '--data', '--db'].includes(args[i - 1])) ?? fileURLToPath(new URL('retrosheet/tran.csv', root)); const lahman = resolve(opt('--lahman') ?? fileURLToPath(new URL('lahman', root)));
  try {
    const rows = readTransactions(decode(readFileSync(file)).text);
    const table = (n) => { const [h, ...b] = parseRows(decode(readFileSync(`${lahman}/${n}.csv`)).text); return b.map((r) => Object.fromEntries(h.map((k, i) => [k.trim(), r[i] ?? '']))); };
    const at = new URL('master/players.json', outDir); if (!existsSync(at)) throw new Error('import the Lahman files first (npm run data:lahman)');
    const d = JSON.parse(readFileSync(at, 'utf8')); const teams = JSON.parse(readFileSync(new URL('teams.json', root), 'utf8'));
    const { clubIds } = await import('./import-lahman.mjs'); const ids = clubIds(table('Teams'), teams);
    const { moves, report } = buildMoves({ rows, people: table('People'), seasons: table('Teams'), teamId: (y, t) => ids.get(`${y}|${t}`), players: d.players });
    console.log(`Transactions: ${report.rows}, ${report.first} to ${report.last}. Not for a listed major league player: ${report.otherPeople}. For someone not in the game: ${report.notInGame}.`);
    console.log(`Players with a history: ${report.players} of ${d.players.length}. Complete enough for a No: ${report.complete}.`);
    if (Object.keys(report.unknownClubs).length) console.log(`Club codes not placed: ${JSON.stringify(report.unknownClubs)}`); if (Object.keys(report.unknownTypes).length) console.log(`Unlisted type codes: ${JSON.stringify(report.unknownTypes)}`);
    if (check) { console.log('Check only: nothing was saved.'); process.exit(0); }
    const db = opt('--db') ?? (process.env.SQLITE_FILE || fileURLToPath(new URL('../var/baseball20.db', import.meta.url))); const n = storeTransactions(db, rows);
    const out = { meta: { source: 'Retrosheet transactions database', notice: 'The transaction information used here was obtained free of charge from and is copyrighted by Retrosheet. Interested parties may contact Retrosheet at "www.retrosheet.org".', seasons: [report.first, LAST] }, players: moves };
    const tmp = new URL('master/moves.json.new', outDir); writeFileSync(tmp, JSON.stringify(out)); renameSync(tmp, new URL('master/moves.json', outDir));
    console.log(`Saved ${n} rows in retrosheet_transactions and data/master/moves.json. Restart the server to use them.`);
  } catch (e) { console.error(`Nothing was saved. ${e.message}`); process.exit(1); }
}
