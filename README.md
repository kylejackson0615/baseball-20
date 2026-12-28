# Baseball 20

A Twenty Questions game about real major league players. The server picks a player, answers typed yes/no questions from data, and keeps the answer to itself until the game ends.

## Run it

You need Node.js 22.13 or newer. There is nothing to install.

```bash
cp .env.example .env
npm start            # http://localhost:3000
npm test
```

That gives you guest play with 23,603 major league players, through the 2026 season, and a local SQLite file.

**Seeing the same few players again and again?** The server is using the 48-player starter set. Look at the `Players:` line it prints when it starts. Keep the whole `data/master/` folder with the app wherever it runs, and make sure `.env` doesn't say `DATASET=sample`. If the folder is missing, the server now stops and says so. It used to carry on with the starter set.

The Lahman CSV files are in `data/lahman/`. To put all their tables in your own database, stop the server and run:

```bash
npm run data:lahman -- data/lahman
npm run data:transactions
```

**Rename the game:** edit `web/config.js`, and the `<title>` in `web/index.html`.

## Add the Lahman history

1. Download the comma-delimited version from <https://sabr.org/lahman-database/> and unzip it, for example to `~/lahman`.
2. Optional, for photos: download the Chadwick register from <https://github.com/chadwickbureau/register> and unzip it, for example to `~/register`.
3. Stop the server, preview the import, run it, then start the server. It picks up the merged players by itself.

```bash
npm run data:lahman -- ~/lahman --register ~/register/data --check   # reports, saves nothing
npm run data:lahman -- ~/lahman --register ~/register/data
```

The import has two parts. The first copies the whole database:

- **Every CSV in the download is imported,** used by the game or not, as `lahman_<table>` in the app's own SQLite file (`SQLITE_FILE`). All seasons are included, the 1871 to 1875 National Association too.
- **Values stay as supplied.** Lahman's player, team, franchise and season ids are untouched, a blank is empty and not zero, and `_line` is the row's place in the file. Every value is read back and compared.
- **Nothing is skipped quietly.** Repeated rows and broken links are kept and reported. A table that can't be read is named with the reason, and the command ends with an error.
- **Accounts, games and statistics are fingerprinted** before and after, in the same transaction. If they change, or anything fails, the whole copy is undone.
- `lahman_tables` lists what was imported. `lahman_player_map` ties every Lahman person to a game player, or says why there is none.

**With Supabase,** add `--postgres lahman.sql`, then load it with `psql "$DATABASE_URL" -f lahman.sql`. It uses a separate `lahman` schema. The SQL editor can't run this file.

The second part merges players into the game's list. It never replaces the bundled players:

- **Ids stay the same.** The 48 players keep their ids, so saved games and statistics still work. New players get `lah-` plus their Lahman id.
- **Matching** uses the MLB id when the register is supplied, then name with birth date, name with debut date, and last name with birth date and debut. A name alone never matches two people.
- **Birth dates can differ.** Deacon White and Moonlight Graham have different birthdays in the two sources. Name, debut date and a shared club-season match them, and the difference is reported.
- **Current status is not used.** The players whose current team was known keep it in `later`, but the question is declined for everyone.
- **Unclear matches are held back,** not guessed. They are listed in the report and not added.
- **Existing facts win.** Lahman fills in what is missing. Every difference is listed in the report with both values.
- **Nothing is deleted.** A player missing from Lahman, or dropped from a later release, stays.
- **Checked before saving.** Duplicate ids, unknown teams, many orphan rows or a missing existing player stop this part, and the old list stays as it was. An impossible total in one season becomes unknown and is reported.
- **Safe to repeat.** The same files give the same result.

It writes three files to `data/master/`: `players.json`, `id-map.json` (which Lahman id became which player, and why) and `import-report.json` (every table with its row counts and seasons, players matched, added and held back, conflicts, repeats and broken links). Each player has a `source` of `mlb`, `lahman` or `mlb+lahman`.

Repeat it after each yearly Lahman release. Add `--include-na` to count the 1871 to 1875 National Association. It has been run twice on the real files, with identical results. It also lists any name in `data/feats.json` it couldn't match. Questions about that feat are declined until the spelling is corrected.

## Turn on accounts (Supabase)

1. Create a Supabase project. In its SQL editor, run `supabase/schema.sql`.
2. In Authentication, keep email sign-in on. Set your site address for confirmation emails.
3. Put `SUPABASE_URL`, `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` in `.env` and restart.

Games and results then live in Postgres. Browsers have no access to the games table. A signed-in user can read only their own results, enforced by row level security. Only the server writes.

**Guest history:** on the server version, games are stored under an anonymous cookie. After signing in, "Add guest games to this account" moves them once. Statistics from the browser-only preview can't be moved.

## Deploy

Use any host that runs a Node process or a container (a `Dockerfile` is included). Static or edge-only hosting won't work.

- Set the variables from `.env.example`, with `COOKIE_SECURE=true` and `TRUST_PROXY=true` behind HTTPS.
- Use Supabase, or give the SQLite file a persistent disk and run one instance.
- Commit `data/master/` with the app, in a private repository. It is the player database, and the server won't start without it. `data/lahman/` (the original files) stays git-ignored. If your own `.gitignore` still lists `data/master/`, remove that line.
- Health check: `/healthz`.
- Before a public or commercial launch, read `DATA_SOURCES.md`. MLB photos and the bundled sample are for non-commercial use.

## Optional: broader phrasing with Claude

Set `AI_INTERPRETER=on` and `ANTHROPIC_API_KEY`. It runs only when the built-in reader doesn't understand the wording. Claude gets the typed question and nothing else, and rewords it. The new wording goes through the same reader and allowlist, and the player confirms it before a turn is used. Claude never answers baseball questions. This has been tested with stand-in replies, not with a live key.

## How it is built

| Part | Where |
|---|---|
| Player data | `data/`, loaded by `server/data.js`, wrapped by `core/catalog.js` |
| Question interpreter and allowlist | `core/interpreter.js`, `core/phrases.js` for whole-sentence patterns |
| Spelling and grammar corrections | `core/spelling.js` and `core/slips.js` for questions, `core/names.js` for player names |
| Query back to a plain question | `core/describe.js` |
| Pitching roles, designated hitter, position pairs | `core/roles.js` |
| Several teams, October by club, seasons by club, position groups | `core/clubs.js` |
| Trades, signings, draft, waivers | `core/moves.js` |
| Birthplaces and country names | `core/places.js` |
| Evaluator: yes, no or unknown | `core/evaluator.js` |
| Lahman import | `scripts/import-lahman.mjs`. All tables: `scripts/lahman-source.mjs`. Players merged by `scripts/merge-players.mjs` |
| Game engine | `core/engine.js`, `core/names.js` |
| Server, sessions, storage | `server/` |
| Screens | `web/` |
| Browser-only preview | `preview/`, built with `npm run build:preview` |

The project uses plain JavaScript modules, not React/Next.js. It was built with no access to the npm registry, and this way every part could be run and tested. The screens talk to the server only through `web/api-client.js`, so a React front end can replace them without touching the game.

**Swap the data source:** write a `data/<name>/players.json` in the same shape and set `DATASET=<name>`.

**Difficulty** is worked out inside the category being played, so one player can be Easy for one team and Expert for another. `core/levels.js` does it in three steps:

1. **Fame:** awards, the Hall of Fame, the value of his seasons against others that year, and how recent he is. `data/recognition.json` adds points for household names that statistics miss. Those points are a judgment call, so change them as you like.
2. **Ties to the category:** for a team, a decade or both, fame counts only as far as he played there, and what he did there counts on its own.
3. **Four levels:** the category is ranked by that score. No level has fewer than 10 players when the category has 40 or more. Smaller ones are shared evenly. Nobody who qualifies is left out.

To set a level by hand, add a line to `data/difficulty.json`: `"id": "easy"` for the categories without a team, `"id@mlb-147": "hard"` for one team, or `"id@mlb-147|2020": "easy"` for one team and decade.

**Choosing the player:** every player who fits the category and level has the same chance. Someone's own last 200 mystery players, finished or not, sit out, up to half of the pool, so a small pool can still repeat but never twice in a row unless it holds one player.

**Checking the data:** `npm run audit` compares every player, club season and league with the Lahman files and the added seasons, checks every Team + Era pool and everyone's playing status, asks the AL and NL questions for everyone, walks every category and level, and plays random games. The size of every level goes to `var/level-audit.csv`. It takes a few minutes and changes nothing. Things a person should look at go to `var/audit-review.json`.

**Leagues and divisions:** `data/teams.json` holds each franchise's league, division and city by season. Update it if teams realign, move or are added.

**Adding a question type:** add the wording to `core/phrases.js` or `core/interpreter.js`, the answer to `core/evaluator.js`, the plain sentence to `core/describe.js` and the shape to `validateQuery`. `tests/language.test.js` checks that the sentence reads back as the same query.

**Two-way players:** a pitcher pitched in 20+ games, or pitching was his main position. A hitter played 50+ games elsewhere, or isn't a pitcher. Players who meet both are in both pools.

## Active, retired and current team

- **Active** means not retired from professional baseball. An unsigned free agent is active and not on a team. "On a team" means a major league 40-man roster.
- `data/status.json` holds the answers and the date they were read. The game shows that date under "Players and data".
- `npm run status:refresh` reads the current rosters and this year's announced retirements from Wikipedia and rebuilds the file. If any roster page is missing or looks wrong, nothing changes. Restart the server afterwards.
- To set one player by hand, add a line to `data/status/retired.txt` or `data/status/articles.txt` and run `npm run status`.
- Evidence is used in this order: a recorded death, a 40-man roster, an announced retirement, a check by hand, then professional games. Someone who played professionally in the latest season counts as active. Someone with no professional game in the last two seasons counts as retired. Anyone else is not confirmed, and the question is declined without using a turn.
- Once a year, get a new Chadwick register and run `npm run status -- --register <its data folder>`.

**Adding a season Lahman doesn't have yet:** `scripts/build-season.mjs` makes `data/season/<year>.json` from Retrosheet's files. The import adds it only for years after Lahman's last one, so a newer Lahman release takes over by itself.

**Team + Era:** a player qualifies with at least one major league game for that franchise in that decade. Earlier homes of the franchise count, so the Expos count for the Nationals.

**Baseball-Reference link:** built from the player's Baseball-Reference id on file, never from his name. A player without an id gets no link.

## Trades, signings and the draft

`npm run data:transactions` reads `data/retrosheet/tran.csv` (Retrosheet's transactions, 1873 to November 2021). It stores every row unchanged as `retrosheet_transactions` in SQLite and writes `data/master/moves.json`. Players are joined by Retrosheet id through Lahman, never by name. Run it again after each Lahman import.

- **Yes** needs a recorded move of that kind. Playing for several teams is never taken as a trade.
- **No** needs a history that explains every club he played for, in order, and a career that ended by 2021. Otherwise the question is declined for free, whoever the player is.
- **A trade counts even if he never played for the new team.** Jackie Robinson was traded to the Giants in December 1956 and retired. Curt Flood was traded to the Phillies and refused to go. Both are a Yes.
- Voided deals, and rows Retrosheet marks as unclear, count neither way.
- Every club that sent him somewhere has to be the one that had him. If not, a move is missing and there is no No for him.
- An approximate date can't settle a question about a year.
- Each move keeps its date, type, sending club and receiving club in `moves.json`. The original row, with Retrosheet's transaction and player ids, is in `retrosheet_transactions`.
- A sale is not a trade, so Babe Ruth was sold to the Yankees and never traded to them.
- Contract extensions, minor league contracts and international signings are not separately recorded, so those questions are refused.

## Teams, October and positions

- "The Angels, Rangers or Athletics" needs any of them. "And", "both" and "all" need every one. "But not both" needs exactly one.
- "Did he play in the postseason with the Yankees?" needs a postseason game for them. "In a season they made the playoffs" needs only a regular-season game that year.
- "Did he play for the Padres before the Rays?" compares his first game for each, within a season too. Going back to a team later doesn't change it, and it is No unless he played for both. "The Mariners after the Reds" is Yes if he played for the Mariners at any time after his first game for the Reds. An old name, such as the Expos, means that name's own years.
- In 1981 the divisions were split in half. A club that won one half gets a declined answer on division titles.
- "The last five years" is the five latest seasons in the records. The years used are shown.
- A season with a team counts once per franchise and year, from games played.
- Left side of the infield: third base or shortstop. Right side: first or second base. Up the middle: catcher, second base, shortstop or center field.

## Player photos

Photos come from MLB, by permanent MLB player id, on the server version only. `data/register/mlb-ids.csv` maps Lahman ids to MLB ids. `npm run data:mlb-ids -- <Chadwick register data folder>` rebuilds it. A match needs the Baseball-Reference id plus the Retrosheet id, or birth year with last name, and an id that fits two people is given to neither. A player with no id or no photo gets the drawn silhouette.

## How roles and birthplace are decided

All of it is in `core/roles.js`, `core/places.js` and the role section of `core/evaluator.js`.

| Question | Yes when |
|---|---|
| Is he a starting pitcher / reliever? | It was his main role, or at least 25% of his games pitched, and he counts as a pitcher |
| Primarily a starter / reliever? | More than half of his games pitched, and pitcher was his main position. An exact tie is No |
| Did he ever start / relieve? | One game is enough |
| Did he go from starting to relieving? | At least two seasons mainly in each role, in that order. Only seasons with 5+ games pitched count. One lone season at either end is declined |
| Is he a designated hitter? | At least 20% of his games |
| Primarily a DH? | More games there than at any other position |
| A full-time DH? | More than half of his games |
| Is he Dominican, was he born in...? | His birthplace, and nothing else |

- A role during part of a career ("a reliever for the Yankees", "a starter in 1995") uses only those games, and needs at least 5 games pitched or 20% of his games there.
- Relief games are games pitched minus games started.
- The DH began in the American League in 1973. A player who finished before then is a certain No.
- A nationality question is read as a birthplace question, and the game shows that wording. Citizenship, ancestry and national teams are never considered.
- Puerto Rico is separate from the United States. England, Scotland, Wales and Northern Ireland are separate, and "British" covers all four.
- A birthplace recorded under a country that no longer exists is only answered when the modern country is certain. Otherwise it is declined.

## Choices worth knowing

- Independent Black clubs outside the seven recognized Negro Leagues (Lahman's EAS, WES, IND, NAC and INT) are in the database but don't count as major league seasons in the game. The National Association is treated the same way.
- All-Star questions follow MLB's count. A player whose only selections were East-West games gets a declined answer, not a No.
- A player on a champion's roster with no postseason game, or a Negro World Series winner, gets a declined answer to "Did he win a World Series?"
- "Red Sox" alone means Boston. Clubs that share a nickname, such as the Memphis Red Sox, need the full name.
- Questions about seasons after the last one in the records are declined.

- Asking the same thing again, or repeating a guess, is free and shows the earlier answer.
- Any major leaguer can be guessed, whatever the category or difficulty. A likely misspelling brings up "Did you mean to type...?" and costs nothing until the corrected name is sent. The suggestions come from the whole name list and never depend on the mystery player.
- `data/known-names.json` adds about 1,300 real players' names while the small sample is loaded. Any other name can still be guessed after a confirmation. A full import knows every player in the database.
- A typo or grammar slip ("I she a pitcher", "Did he played for the Mets?") is never answered straight away. The app offers the corrected question and waits for "Yes, ask that" or "No, type it again". This is free. If the corrected question was already answered, it shows that answer instead of asking again. Shorthand and common variants ("Phils", "lefthanded") are read as they are. The rules are in `core/spelling.js` and `core/slips.js`.
- Shorthand such as "Pitcher?", "Yankees?" and "500 HR?" costs one turn. The history shows what was typed and how it was read.
- Random Guess uses a turn (or the final guess) and always ends the game. It draws from the chosen pool minus names already guessed, and ignores the answers so far. A lucky win counts as a win but not as a best performance.
- Give Up ends the game as a loss at any point, including after turn 20.
- "Most of his career" means more regular-season games with that franchise, league or division than with any other, even if under half. "Majority" and "more than half" mean over 50%.
- The Negro Leagues of 1920 to 1948 count as their own league. "In both leagues" means the American and the National.
- An award counts for a team only if he played for that team that season. If he played for two and the source can't tell which, a question about either is declined.
- "Current league" and "current division" questions are declined for retired players and players with no major league team. "Does he currently play for the Yankees?" is still No for them.
- "The data can't settle that" can itself be a small hint. It is free, and better than a wrong No.
- Dropping an unfinished game doesn't count as a loss.
- Rate limits and duplicate-click protection are on. Rate limits are per process.
