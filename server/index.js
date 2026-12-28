import { existsSync } from 'node:fs';
import { createApp } from './app.js';
import { loadCatalog } from './data.js';
import { sqliteStore } from './store-sqlite.js';
import { supabaseClient } from './supabase.js';
import { aiInterpreter } from './ai-interpreter.js';

if (existsSync('.env')) process.loadEnvFile('.env');
const env = process.env;
const catalog = loadCatalog();
if (catalog.meta.isSample) console.warn('WARNING: DATASET=sample is set, so only the 48 starter players are loaded and they will repeat often. Remove it from .env to use every player.');
const sb = env.SUPABASE_URL && env.SUPABASE_ANON_KEY && env.SUPABASE_SERVICE_ROLE_KEY
  ? supabaseClient({ url: env.SUPABASE_URL, anonKey: env.SUPABASE_ANON_KEY, serviceKey: env.SUPABASE_SERVICE_ROLE_KEY }) : null;
const ai = env.AI_INTERPRETER === 'on' && env.ANTHROPIC_API_KEY ? aiInterpreter({ apiKey: env.ANTHROPIC_API_KEY, model: env.ANTHROPIC_MODEL || undefined, catalog }) : null;

const app = createApp({
  catalog, ai, auth: sb?.auth ?? null, store: sb?.store ?? sqliteStore(env.SQLITE_FILE || 'var/baseball20.db'),
  photos: env.PHOTO_PROVIDER || 'mlb', secure: env.COOKIE_SECURE === 'true', trustProxy: env.TRUST_PROXY === 'true',
});
const port = Number(env.PORT || 3000);
app.listen(port, () => {
  console.log(`Ready at http://localhost:${port}`);
  console.log(`Players: ${catalog.players.length} (${catalog.meta.label}). Storage: ${sb ? 'Supabase' : 'local SQLite'}. Accounts: ${sb ? 'on' : 'off'}. AI interpreter: ${ai ? 'on' : 'off'}.`);
});
