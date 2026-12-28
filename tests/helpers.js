import { loadCatalog } from '../server/data.js';
import { interpret } from '../core/interpreter.js';
import { evaluate } from '../core/evaluator.js';
export const cat = loadCatalog('sample');
export const who = (name) => { const p = cat.players.find((x) => x.name === name); if (!p) throw new Error(`no ${name}`); return p; };
export const parse = (q) => interpret(q, cat);
// Full path from typed text to an answer.
export function answer(q, name) { const r = parse(q); if (!r.ok) return `rejected:${r.code}`; return evaluate(r.query, who(name), cat); }
