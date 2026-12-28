// Loads the active dataset: every player, from data/master. DATASET overrides it.
// The 48-player starter set is used only when asked for by name. It used to be a silent fallback, so a copy of the app that was
// missing data/master looked fine but kept picking the same few players.
import { readFileSync, existsSync } from 'node:fs';
import { createCatalog } from '../core/catalog.js';

const at = (p) => new URL(`../data/${p}`, import.meta.url);
const json = (p) => JSON.parse(readFileSync(at(p), 'utf8'));

export function loadCatalog(name = process.env.DATASET || 'master') {
  if (!/^[a-z0-9-]+$/.test(name)) throw new Error('DATASET must be a folder name inside data/.');
  if (!existsSync(at(`${name}/players.json`))) throw new Error(`The player database is missing (data/${name}/players.json). Copy that folder from the project package, or build it with: npm run data:lahman -- data/lahman, then npm run data:transactions. To play with only the 48 starter players, set DATASET=sample.`);
  // Trades and signings come from their own file, so either source can be updated alone.
  const moves = existsSync(at(`${name}/moves.json`)) ? json(`${name}/moves.json`) : null;
  const status = existsSync(at('status.json')) ? json('status.json') : null;
  return createCatalog({ moves, status, dataset: json(`${name}/players.json`), teams: json('teams.json'), difficulty: json('difficulty.json'), recognition: json('recognition.json').points, knownNames: json('known-names.json').names });
}
