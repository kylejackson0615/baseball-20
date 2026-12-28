// Assembles the browser-only preview in dist/preview from the same screens, core and data.
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { pack, packMoves } from '../core/pack.js';
const root = fileURLToPath(new URL('../', import.meta.url)); const out = `${root}dist/preview/`;
rmSync(out, { recursive: true, force: true }); mkdirSync(`${out}data`, { recursive: true });
cpSync(`${root}web`, out, { recursive: true }); cpSync(`${root}core`, `${out}core`, { recursive: true });
cpSync(`${root}preview/api-client.js`, `${out}api-client.js`);
for (const f of ['teams.json', 'difficulty.json', 'recognition.json', 'known-names.json', 'status.json']) cpSync(`${root}data/${f}`, `${out}data/${f}`);
// Every player, unless DATASET=sample asks for the starter set. A missing database stops the build.
const from = process.env.DATASET || 'master'; if (!existsSync(`${root}data/${from}/players.json`)) throw new Error(`data/${from}/players.json is missing. See "Add the Lahman history" in the README.`); const d = JSON.parse(readFileSync(`${root}data/${from}/players.json`, 'utf8'));
writeFileSync(`${out}data/players.json`, JSON.stringify(pack(d)));
if (existsSync(`${root}data/${from}/moves.json`)) writeFileSync(`${out}data/moves.json`, JSON.stringify(packMoves(JSON.parse(readFileSync(`${root}data/${from}/moves.json`, 'utf8')))));
console.log(`${d.players.length} players from data/${from}.`);
console.log('Built dist/preview. Serve that folder with any static file server.');
