// Screens only. Rules, answers and the mystery player live behind the api object.
import { TITLE, TAGLINE } from './config.js';
import { createApi } from './api-client.js';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids.filter((k) => k !== null && k !== undefined)); return n; };
const CATEGORY = { all: 'All MLB Players', hitters: 'Hitters', pitchers: 'Pitchers', era: 'By Era', team: 'By Team', teamera: 'Team + Era' };
const LEVEL = { easy: ['Easy', 'Stars, and the names most tied to the team or era you pick.'], medium: ['Medium', 'Established players, and stars who were only around for part of it.'], hard: ['Hard', 'Role players, short stays and lesser-known names.'], expert: ['Expert', 'Brief appearances and names only devoted fans know.'] };
const MODE = { classic: ['Classic 20 Questions', 'One player, 20 turns.'], unlimited: ['Unlimited Random Players', 'Same 20-turn rules. Play Again deals the next random player straight away, for as long as you like. Players can repeat.'] };
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

let api; let cfg; let game = null; let me = { signedIn: false }; let busy = false; let run = 1;
const pick = { category: 'all', difficulty: 'easy', decade: null, team: null, teamEra: 1990, mode: 'classic' };
const chosen = () => { const { teamEra, ...s } = pick; return s.category === 'teamera' ? { ...s, decade: teamEra } : s; };
const uid = () => globalThis.crypto?.randomUUID?.() ?? `a${Date.now()}${Math.random().toString(36).slice(2)}`;
const over = (g) => g.status === 'won' || g.status === 'lost';
const describe = (s) => `${s.category === 'era' ? `By Era, ${s.decade}s` : s.category === 'team' ? `By Team, ${s.teamName}` : s.category === 'teamera' ? `Team + Era, ${s.teamName}, ${s.decade}s` : CATEGORY[s.category]} · ${LEVEL[s.difficulty][0]} · ${MODE[s.mode][0]}`;

for (const n of document.querySelectorAll('[data-title]')) n.textContent = TITLE;
document.title = TITLE; $('tagline').textContent = TAGLINE;

function show(id) { for (const s of ['home', 'game', 'result', 'loading']) $(s).hidden = s !== id; scrollTo(0, 0); }

// ---- home ----
function radios(box, name, options, onPick) {
  $(box).replaceChildren(...options.map(([v, label]) => el('label', {}, el('input', { type: 'radio', name, id: `${name}-${v}`, value: v, checked: String(pick[name]) === String(v), onchange: () => { pick[name] = v; onPick(); } }), el('span', { textContent: label }))));
}
function teamOptions() {
  const opt = (t) => el('option', { value: t.id, textContent: t.label });
  // Team + Era offers today's 30 franchises. The older clubs were gone before the 1960s.
  const now = cfg.franchises.filter((t) => t.current); const both = pick.category === 'teamera'; if (both && !now.some((t) => t.id === pick.team)) pick.team = now.find((t) => t.label === 'New York Yankees')?.id ?? now[0].id;
  $('team').replaceChildren(el('optgroup', { label: 'Current franchises' }, ...now.map(opt)), ...(both ? [] : [el('optgroup', { label: 'Historical clubs' }, ...cfg.franchises.filter((t) => !t.current).map(opt))]));
  $('team').value = pick.team; $('team').onchange = () => { pick.team = $('team').value; drawSetup(); };
}
function drawSetup() {
  const both = pick.category === 'teamera'; if (both !== !$('teamEraBox').hidden) teamOptions();
  $('eraBox').hidden = pick.category !== 'era'; $('teamBox').hidden = !both && pick.category !== 'team'; $('teamEraBox').hidden = !both; $('teamHint').hidden = both;
  $('levelHint').textContent = LEVEL[pick.difficulty][1]; $('modeHint').textContent = MODE[pick.mode][1];
  // Decades before the club existed can't be picked. If one was, the nearest decade it played in is used.
  if (both) { const played = (d) => Object.values(cfg.open).some((o) => o[`${pick.team}|${d}`]); const all = cfg.meta.teamEras; if (!played(pick.teamEra)) pick.teamEra = all.find((d) => d > pick.teamEra && played(d)) ?? all.findLast(played); for (const i of $('teamEra').querySelectorAll('input')) { i.disabled = !played(+i.value); i.checked = +i.value === pick.teamEra; } }
  // The server says only whether a choice has anyone in it, never how many.
  const ok = cfg.open[pick.difficulty][{ era: pick.decade, team: pick.team, teamera: `${pick.team}|${pick.teamEra}` }[pick.category] ?? pick.category] === true;
  $('play').disabled = !ok; const what = { team: 'team', teamera: 'team and era' }[pick.category] ?? 'decade';
  $('poolText').textContent = ok ? '' : `Nothing to play at ${LEVEL[pick.difficulty][0]} with that ${what}. Pick another difficulty${both ? ', team or era' : ` or ${what}`}.`;
  $('setupError').textContent = '';
}
async function home() {
  show('home');
  $('replace').hidden = true;
  const live = game && !over(game);
  $('resume').hidden = !live;
  if (live) $('resumeText').textContent = `Game in progress: ${describe(game.settings)}. ${game.status === 'final' ? 'Final guess waiting.' : `${plural(game.turnsLeft, 'turn')} left.`}`;
  drawSetup(); drawAccount(); await drawStats();
}
async function drawStats() {
  const s = await api.stats().catch((e) => ({ error: e.message }));
  if (s.error) { $('stats').replaceChildren(el('p', { className: 'error', textContent: s.error })); return; }
  $('statsNote').textContent = cfg.mode === 'preview' ? 'Saved only in this browser. Clearing its data erases them, and they do not move to an account.' : me.signedIn ? 'Saved to your account.' : `Guest statistics, tied to this browser${cfg.accounts ? '. Sign in to keep them on an account.' : '.'}`;
  if (!s.played) { $('stats').replaceChildren(el('p', { textContent: 'No finished games yet. Your wins, streaks and best performances will show here.' })); return; }
  const v = (x, u = '') => (x === null ? '–' : `${x}${u}`);
  const nums = el('div', { className: 'nums' }, ...[[s.played, 'Games'], [s.wins, 'Wins'], [s.losses, 'Losses'], [v(s.winPct, '%'), 'Win rate'], [v(s.avgTurns), 'Turns per win'], [s.currentStreak, 'Win streak'], [s.longestStreak, 'Longest streak']].map(([b, l]) => el('div', {}, el('b', { textContent: b }), el('span', { textContent: l }))));
  const table = el('table', {}, el('tr', {}, ...['Difficulty', 'Won', 'Lost', 'Rate'].map((t) => el('th', { scope: 'col', textContent: t }))), ...Object.entries(s.byDifficulty).map(([d, x]) => el('tr', {}, el('td', { textContent: LEVEL[d][0] }), el('td', { textContent: x.wins }), el('td', { textContent: x.losses }), el('td', { textContent: v(x.winPct, '%') }))));
  const list = (rows) => el('ol', { className: 'games' }, ...rows.map((r) => el('li', {}, el('span', { textContent: r.player }), el('span', { textContent: `${r.won ? (r.random ? 'Won on a random guess' : r.finalGuess ? 'Won on the final guess' : `Won in ${r.turns}`) : r.gaveUp ? 'Gave up' : 'Lost'} · ${LEVEL[r.difficulty][0]}` }))));
  $('stats').replaceChildren(nums, el('div', { className: 'cols' }, el('div', {}, el('h3', { textContent: 'By difficulty' }), table), el('div', {}, el('h3', { textContent: 'Best performances' }), s.best.length ? list(s.best) : el('p', { textContent: 'Win a game to set one.' })), el('div', {}, el('h3', { textContent: 'Recent games' }), list(s.recent.slice(0, 6)))));
}
function drawData() {
  const m = cfg.meta;
  const p = (t) => el('p', { textContent: t });
  $('data').replaceChildren(
    p(m.isSample ? `This is a small verified sample of real players, not the full MLB history. It covers seasons from ${m.seasons[0]} to ${m.seasons[1]}. Season lines were checked against official career totals.` : `Major league players from ${m.seasons[0]} to ${m.seasons[1]}.`),
    p(m.coverageNote ?? 'The 1871 to 1875 National Association is not counted as a major league. Negro Leagues seasons from 1920 to 1948 are counted where the source has them.'),
    ...(m.moves ? [p(`Trades, signings, the draft and other moves run to ${m.moves.to}. A No needs a history that accounts for every club he played for. Otherwise the question is declined for free.`)] : []),
    ...(m.status ? [p(`Current teams and playing status are as of ${m.status.asOf}. Active means he hasn't retired from professional baseball, with or without a team. ${m.status.source}`)] : []),
    ...(cfg.mode === 'preview' ? [p('Preview limits: the game runs inside your browser, so someone who opens the developer tools could find the answer. Player photos, accounts and a shared database need the server version.')] : []));
  $('source').textContent = `Data: ${m.source}. Updated ${m.lastUpdated}. ${m.notice}${m.moves ? ` ${m.moves.notice}` : ''}`;
}
function drawAccount() {
  $('who').textContent = me.signedIn ? me.email : 'Playing as a guest';
  if (cfg.mode === 'preview') { $('account').replaceChildren(); return; }
  const box = $('account'); const h = el('h2', { textContent: 'Account' }); const msg = el('p', { className: 'hint', role: 'status' });
  if (!cfg.accounts) { box.replaceChildren(h, el('p', { textContent: 'Accounts are not set up on this server. Guest play works without one.' })); return; }
  if (me.signedIn) {
    const out = el('button', { type: 'button', className: 'btn', textContent: 'Sign out', onclick: async () => { await api.signOut(); location.reload(); } });
    const claim = me.guestGames ? el('button', { type: 'button', className: 'btn light', textContent: `Add ${plural(me.guestGames, 'guest game')} to this account`, onclick: async () => { try { await api.claim(); me = await api.me(); drawAccount(); drawStats(); } catch (e) { msg.textContent = e.message; } } }) : null;
    box.replaceChildren(...[h, el('p', { textContent: `Signed in as ${me.email}.` }), claim, out, msg].filter(Boolean)); return;
  }
  const email = el('input', { id: 'email', type: 'email', autocomplete: 'email', required: true }); const pw = el('input', { id: 'password', type: 'password', autocomplete: 'current-password', minLength: 8, required: true });
  const go = (fn) => async () => { msg.textContent = ''; try { const r = await fn(email.value, pw.value); if (r.signedIn) location.reload(); else msg.textContent = r.message; } catch (e) { msg.textContent = e.message; } };
  const form = el('form', { onsubmit: (e) => { e.preventDefault(); go(api.signIn)(); } }, el('div', {}, el('label', { htmlFor: 'email', textContent: 'Email' }), email), el('div', {}, el('label', { htmlFor: 'password', textContent: 'Password' }), pw), el('div', {}, el('button', { className: 'btn light', textContent: 'Sign in' }), el('button', { type: 'button', className: 'btn', textContent: 'Create account', onclick: () => form.reportValidity() && go(api.signUp)() })), msg);
  box.replaceChildren(h, el('p', { textContent: 'Optional. Sign in to keep your statistics on any device. You can add games played as a guest in this browser.' }), form);
}

async function start(settings, errorBox) {
  if (busy) return; busy = true;
  try { game = (await api.start(settings)).game; $('replace').hidden = true; closeGuess(); say(''); $('question').value = ''; $('name').value = ''; draw(); $('question').focus(); }
  catch (e) { $(errorBox).textContent = e.message; } finally { busy = false; }
}
$('setup').addEventListener('submit', (e) => { e.preventDefault(); if ($('play').disabled) return; if (game && !over(game)) { $('replace').hidden = false; $('replaceYes').focus(); return; } run = 1; start(chosen(), 'setupError'); });
$('replaceYes').onclick = () => { run = 1; start(chosen(), 'setupError'); };
$('replaceNo').onclick = () => { $('replace').hidden = true; $('play').focus(); };
$('resumeBtn').onclick = () => { draw(); };
$('brand').onclick = () => home(); $('leave').onclick = () => home(); $('toHome').onclick = () => home();
$('again').onclick = () => { run += 1; start(game.settings, 'againError'); };

// ---- game ----
function entry(h) {
  if (h.type === 'giveup') return el('li', {}, el('span', { className: 'n', textContent: '–' }), el('span', { className: 't', textContent: 'You gave up' }), el('span', { className: 'a miss', textContent: 'Loss' }));
  const guess = h.type !== 'question';
  const mark = h.type === 'question' ? h.answer : h.correct ? 'Correct' : 'Wrong';
  return el('li', {}, el('span', { className: 'n', textContent: h.turn ?? 'F' }), el('span', { className: 't', textContent: guess ? `${{ final: 'Final guess', random: 'Random guess', guess: 'Guess' }[h.type]}: ${h.text}` : h.text }, h.read ? el('small', { textContent: `Read as: ${h.read}` }) : null), el('span', { className: `a ${guess ? (h.correct ? 'Yes' : 'miss') : h.answer}`, textContent: mark }));
}
function draw() {
  if (over(game)) return drawResult();
  show('game');
  const final = game.status === 'final';
  $('left').textContent = game.turnsLeft; $('leftLabel').textContent = game.turnsLeft === 1 ? 'turn left' : 'turns left';
  $('chips').textContent = describe(game.settings) + (game.settings.mode === 'unlimited' && run > 1 ? ` · Player ${run} in a row` : '');
  const by = new Map(game.history.map((h) => [h.turn, h]));
  $('line').replaceChildren(...Array.from({ length: 20 }, (_, i) => { const h = by.get(i + 1); return h ? el('li', { className: h.type === 'guess' ? 'miss' : h.answer, textContent: h.type === 'guess' ? '✕' : h.answer[0] }) : el('li', { className: i === game.turnsUsed ? 'next' : '' }); }));
  $('finalBand').hidden = !final; $('askForm').hidden = final; $('openGuess').hidden = final;
  $('guessHint').textContent = final ? 'This guess is free, and it is your last.' : 'A guess costs one turn.';
  if (final) $('guessForm').hidden = false;
  $('log').replaceChildren(...(game.history.length ? game.history.map(entry) : [el('li', { className: 'empty', textContent: 'Your questions and answers will be listed here. Try a team, a decade, a position or an award. Short forms like "Pitcher?" or "500 HR?" work too.' })]));
  $('log').scrollTop = $('log').scrollHeight;
}
function drawResult() {
  show('result');
  const won = game.status === 'won'; const last = game.history.at(-1);
  const how = { final: ', plus the final guess', random: `. Random guess: ${last.text}`, giveup: '. You gave up' }[last.type] ?? '';
  $('outcome').className = `outcome ${won ? 'won' : 'lost'}`; $('outcome').textContent = won ? 'You win' : 'The app wins';
  $('rname').textContent = game.reveal.name;
  $('rturns').textContent = `${plural(game.turnsUsed, 'turn')} used${how}.`;
  $('again').textContent = game.settings.mode === 'unlimited' ? 'Play Again: next player' : 'Play Again';
  $('rlog').replaceChildren(...game.history.map(entry)); $('againError').textContent = '';
  // The player's Baseball-Reference page. The site doesn't allow copies of its pages, so this is a link, not a picture of the page.
  const ref = game.reveal.bref; $('bref').hidden = !ref; if (ref) { $('bref').href = ref; $('bref').setAttribute('aria-label', `Baseball-Reference Player Page: ${game.reveal.name}. Opens in a new tab`); }
  const box = $('portrait');
  box.innerHTML = '<svg viewBox="0 0 213 320" role="img" aria-label="No photo available"><rect width="213" height="320" fill="#1c365f"/><path d="M16 320c4-66 34-92 90.5-92S193 254 197 320z" fill="#6f8cb8"/><path d="M88 178h37v56c0 14-37 14-37 0z" fill="#587aa9"/><ellipse cx="106.5" cy="142" rx="44" ry="54" fill="#6f8cb8"/><path d="M59 126c0-42 20-60 47.5-60S154 84 154 126c-28-11-67-11-95 0z" fill="#9db4d6"/><path d="M61 126c28-11 75-11 112 4-5 9-18 10-28 7-25-7-55-7-82 0z" fill="#8aa4ca"/></svg>';
  const ph = game.reveal.photo;
  if (ph) { const img = el('img', { alt: `Photo of ${game.reveal.name}`, referrerPolicy: 'no-referrer' }); img.onload = () => box.replaceChildren(img, el('small', { textContent: `Photo: ${ph.credit}` })); img.src = ph.url; }
  $('rname').focus({ preventScroll: true });
}
function say(message, buttons = []) {
  const n = $('notice'); n.hidden = !message; n.replaceChildren();
  if (message) n.append(el('p', { textContent: message }), ...buttons.map(([label, fn]) => el('button', { type: 'button', className: 'btn', textContent: label, onclick: fn })));
}
function closeGuess() { $('guessForm').hidden = true; $('openGuess').setAttribute('aria-expanded', 'false'); $('openGuess').textContent = 'Guess the player'; }
$('openGuess').onclick = () => { const open = $('guessForm').hidden; if (!open) return closeGuess(); $('guessForm').hidden = false; $('openGuess').setAttribute('aria-expanded', 'true'); $('openGuess').textContent = 'Close guess'; $('name').focus(); };

// One submission at a time. A retry after a dropped connection reuses the same action id, so it can't cost a second turn.
const LOCK = ['askBtn', 'guessBtn', 'openGuess', 'randomBtn', 'giveUpBtn'];
let pending = null;
async function submit(kind, input, text, unlisted = false) {
  if (busy || !game || over(game)) return;
  const value = (text ?? $(input).value).trim(); if (!value) { $(input).focus(); return; }
  busy = true; for (const b of LOCK) $(b).disabled = true;
  if (!pending || pending.kind !== kind || pending.value !== value || pending.unlisted !== unlisted || pending.game !== game.id) pending = { kind, value, unlisted, game: game.id, id: uid() };
  try {
    const { result, game: g } = await api[kind](game.id, value, pending.id, unlisted);
    pending = null; game = g; say('');
    if (result.accepted) {
      $(input).value = '';
      if (kind === 'guess' && g.status === 'active') closeGuess();
      $('said').textContent = kind === 'ask' ? `${result.read ? `Read as: ${result.read} ` : ''}${result.answer}. ${plural(g.turnsLeft, 'turn')} left.` : result.correct ? 'Correct.' : `Wrong guess. ${plural(g.turnsLeft, 'turn')} left.`;
      draw(); if (!over(g)) $(g.status === 'final' ? 'name' : 'question').focus();
    } else {
      $(input).value = value;
      const only = result.code === 'confirm' && result.suggestions.length === 1; const one = result.code === 'suggest' && result.options.length === 1;
      const cost = game.status === 'final' ? 'It uses your final guess.' : 'It costs a turn.';
      const opts = (result.suggestions ?? []).map((s) => [only ? 'Yes, ask that' : s, () => { $('question').value = s; submit('ask', 'question', s); }]).concat((result.options ?? []).map((o) => [one ? `Yes, guess ${o}` : o, () => { $('name').value = o; submit('guess', 'name', o); }]));
      if (['confirm', 'suggest'].includes(result.code)) opts.push([result.code === 'confirm' ? (only ? 'No, type it again' : 'None of these') : 'Edit the name', () => { say(''); $(input).focus(); if (result.code === 'confirm') $(input).select(); else $(input).setSelectionRange?.(value.length, value.length); }]);
      if (result.canUse) opts.push([`Guess ${result.canUse} anyway. ${cost}`, () => submit('guess', 'name', value, true)]);
      if (result.code === 'use_guess') { $('question').value = ''; $('guessForm').hidden = false; $('openGuess').setAttribute('aria-expanded', 'true'); $('openGuess').textContent = 'Close guess'; }
      say([result.message, result.hint].filter(Boolean).join(' '), opts);
      if (opts.length) $('notice').querySelector('button').focus(); else { $(result.code === 'use_guess' ? 'name' : input).focus(); $(input).select?.(); }
    }
  } catch (e) { if (!e.retry) pending = null; $(input).value = value; say(e.message, [['Try again', () => submit(kind, input, value, unlisted)]]); }
  finally { busy = false; for (const b of LOCK) $(b).disabled = false; }
}

// Random Guess and Give Up both end the game, so each asks first.
async function finish(kind) {
  if (busy || !game || over(game)) return;
  busy = true; for (const b of LOCK) $(b).disabled = true;
  if (!pending || pending.kind !== kind || pending.game !== game.id) pending = { kind, game: game.id, id: uid() };
  try { game = (await api[kind](game.id, null, pending.id)).game; pending = null; say(''); draw(); }
  catch (e) { if (!e.retry) pending = null; say(e.message, [['Try again', () => finish(kind)]]); }
  finally { busy = false; for (const b of LOCK) $(b).disabled = false; }
}
function confirmEnd(message, label, kind) {
  say(message, [[label, () => finish(kind)], ['Keep playing', () => { say(''); $(game.status === 'final' ? 'name' : 'question').focus(); }]]);
  $('notice').querySelector('button').focus(); $('notice').scrollIntoView({ block: 'nearest' });
}
$('randomBtn').onclick = () => { if (!busy) confirmEnd(`This names a random player from your pool that you haven't guessed yet. ${game.status === 'final' ? 'It uses your final guess.' : 'It uses a turn.'} The game ends either way.`, 'Make a random guess', 'random'); };
$('giveUpBtn').onclick = () => { if (!busy) confirmEnd('Give up now? The player is revealed and the game counts as a loss.', 'Give up', 'giveUp'); };
$('askForm').addEventListener('submit', (e) => { e.preventDefault(); submit('ask', 'question'); });
$('guessForm').addEventListener('submit', (e) => { e.preventDefault(); submit('guess', 'name'); });

// ---- boot ----
async function boot() {
  try {
    api = await createApi(); cfg = await api.config();
    [me, { game }] = await Promise.all([api.me(), api.current()]);
    pick.decade = cfg.decades.includes(1990) ? 1990 : cfg.decades[0];
    pick.team = cfg.franchises.find((t) => t.current && t.label === 'New York Yankees')?.id ?? cfg.franchises[0].id;
    if (game) Object.assign(pick, game.settings, { decade: game.settings.category === 'era' ? game.settings.decade : pick.decade, teamEra: game.settings.category === 'teamera' ? game.settings.decade : pick.teamEra, team: game.settings.team ?? pick.team });
    teamOptions();
    radios('category', 'category', Object.entries(CATEGORY), drawSetup); radios('decade', 'decade', cfg.decades.map((d) => [d, `${d}s`]), drawSetup); radios('teamEra', 'teamEra', cfg.meta.teamEras.map((d) => [d, `${d}s`]), drawSetup);
    radios('difficulty', 'difficulty', Object.entries(LEVEL).map(([k, [l]]) => [k, l]), drawSetup); radios('mode', 'mode', Object.entries(MODE).map(([k, [l]]) => [k, l]), drawSetup);
    drawData(); drawAccount(); if (game) draw(); else await home();
  } catch (e) { show('loading'); $('loading').replaceChildren(el('p', { role: 'alert', textContent: e.message })); }
}
boot();
