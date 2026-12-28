// Lahman player id -> MLB id, from the Chadwick register (github.com/chadwickbureau/register, ODC Attribution License).
//   node scripts/match-mlb-ids.mjs <register data folder> [<Lahman CSV folder>]
// The MLB id picks the headshot, so a wrong match would show another man's face. A match needs Baseball-Reference's id and one more
// agreement: the Retrosheet id, or birth year with last name. An id that would fit two people is given to neither.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decode, parseRows } from './lahman-source.mjs';
import { parseName } from '../core/text.js';

const table = (f) => { const [h, ...b] = parseRows(decode(readFileSync(f)).text); return b.map((r) => Object.fromEntries(h.map((k, i) => [k.trim(), r[i] ?? '']))); };
const same = (a, b) => parseName(a).compact === parseName(b).compact;

export function matchIds(people, register) {
  const by = new Map(); for (const r of register) if (r.key_bbref && r.key_mlbam) { if (!by.has(r.key_bbref)) by.set(r.key_bbref, []); by.get(r.key_bbref).push(r); }
  const out = new Map(); const uses = new Map(); let refused = 0;
  for (const p of people) {
    const hits = (by.get(p.bbrefID) ?? []).filter((r) => (p.retroID && r.key_retro ? p.retroID === r.key_retro : !!p.birthYear && p.birthYear === r.birth_year && same(p.nameLast, r.name_last)));
    if (hits.length !== 1) { if (by.has(p.bbrefID)) refused++; continue; }
    out.set(p.playerID, Number(hits[0].key_mlbam)); uses.set(hits[0].key_mlbam, (uses.get(hits[0].key_mlbam) ?? 0) + 1);
  }
  let shared = 0; for (const [k, v] of out) if (uses.get(String(v)) > 1) { out.delete(k); shared++; }
  return { ids: out, refused, shared };
}
export const readRegister = (dir) => readdirSync(dir, { recursive: true }).map(String).filter((f) => /people-?\w*\.csv$/i.test(f)).flatMap((f) => table(join(dir, f)).filter((r) => r.key_bbref && r.key_mlbam));

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dir = process.argv[2]; if (!dir || !existsSync(dir)) { console.error('Usage: node scripts/match-mlb-ids.mjs <register data folder> [<Lahman CSV folder>]'); process.exit(1); }
  const people = table(join(process.argv[3] ?? fileURLToPath(new URL('../data/lahman/', import.meta.url)), 'People.csv')); const { ids, refused, shared } = matchIds(people, readRegister(dir));
  const out = new URL('../data/register/', import.meta.url); mkdirSync(out, { recursive: true });
  writeFileSync(new URL('mlb-ids.csv', out), `lahman_id,key_mlbam\n${[...ids].sort(([a], [b]) => (a < b ? -1 : 1)).map((r) => r.join()).join('\n')}\n`);
  console.log(`Matched ${ids.size} of ${people.length} people. Refused because a second fact did not agree: ${refused}. Dropped because two people shared an id: ${shared}.`);
}
