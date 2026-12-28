// Developer aid: node scripts/try.mjs "Did he win an MVP?" "Babe Ruth"
import { loadCatalog } from '../server/data.js';
import { interpret } from '../core/interpreter.js';
import { evaluate } from '../core/evaluator.js';
const cat = loadCatalog();
const [q, name] = process.argv.slice(2);
const r = interpret(q, cat);
console.log(r);
const p = cat.players.find((x) => x.name === name);
if (r.ok && p) console.log(name, '->', evaluate(r.query, p, cat));
