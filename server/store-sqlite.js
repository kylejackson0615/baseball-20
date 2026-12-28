// Local storage in one SQLite file (built into Node). Good for development or a single server.
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export function sqliteStore(file) {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file, { timeout: 5000 }); // waits out a data import
  db.exec(`pragma journal_mode = wal;
    create table if not exists games (id text primary key, owner text not null, state text not null, version integer not null, active integer not null, updated_at integer not null);
    create index if not exists games_owner on games (owner, active);
    create table if not exists results (game_id text primary key, guest_id text, user_id text, data text not null, at integer not null);
    create index if not exists results_guest on results (guest_id); create index if not exists results_user on results (user_id);`);
  const q = (sql) => db.prepare(sql);
  return {
    kind: 'sqlite',
    async createGame(owner, game) {
      q('update games set active = 0 where owner = ?').run(owner);
      q('insert into games values (?, ?, ?, 1, 1, ?)').run(game.id, owner, JSON.stringify(game), Date.now());
    },
    async getGame(owner, id) { const r = q('select state, version from games where id = ? and owner = ?').get(id, owner); return r ? { game: JSON.parse(r.state), version: r.version } : null; },
    async currentGame(owner) { const r = q('select state, version from games where owner = ? and active = 1 order by updated_at desc limit 1').get(owner); return r ? { game: JSON.parse(r.state), version: r.version } : null; },
    // The mystery players of the latest games, newest first, finished or not. Only the server sees this.
    async recentPlayers(owner, n) { return q("select json_extract(state, '$.playerId') as id from games where owner = ? order by updated_at desc, rowid desc limit ?").all(owner, n).map((r) => r.id); },
    // Saves only if nobody else changed the game since it was read.
    async saveGame(owner, game, version) { return q('update games set state = ?, version = version + 1, updated_at = ? where id = ? and owner = ? and version = ?').run(JSON.stringify(game), Date.now(), game.id, owner, version).changes === 1; },
    async addResult({ guestId, userId }, r) { q('insert or ignore into results values (?, ?, ?, ?, ?)').run(r.gameId, guestId ?? null, userId ?? null, JSON.stringify(r), r.at); },
    async results({ guestId, userId }) { return (userId ? q('select data from results where user_id = ? order by at').all(userId) : q('select data from results where guest_id = ? and user_id is null order by at').all(guestId)).map((r) => JSON.parse(r.data)); },
    async claimGuest(guestId, userId) { return Number(q('update results set user_id = ? where guest_id = ? and user_id is null').run(userId, guestId).changes); },
    close: () => db.close(),
  };
}
