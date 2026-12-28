// Personal statistics from a list of finished games (oldest first).
export function summarize(results) {
  const list = [...results].sort((a, b) => a.at - b.at);
  const wins = list.filter((r) => r.won);
  let run = 0; let longest = 0;
  for (const r of list) { run = r.won ? run + 1 : 0; longest = Math.max(longest, run); }
  const line = (rs) => { const w = rs.filter((r) => r.won); return { played: rs.length, wins: w.length, losses: rs.length - w.length, winPct: rs.length ? Math.round((w.length / rs.length) * 100) : null, avgTurns: w.length ? Math.round((w.reduce((s, r) => s + r.turns, 0) / w.length) * 10) / 10 : null }; };
  return {
    ...line(list), currentStreak: run, longestStreak: longest,
    // A lucky draw counts as a win but isn't a best performance.
    best: wins.filter((r) => !r.random).sort((a, b) => a.turns - b.turns || b.at - a.at).slice(0, 5),
    byDifficulty: Object.fromEntries(['easy', 'medium', 'hard', 'expert'].map((d) => [d, line(list.filter((r) => r.difficulty === d))])),
    recent: list.slice(-20).reverse(),
  };
}
