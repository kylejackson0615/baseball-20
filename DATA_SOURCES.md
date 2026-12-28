# Data sources

Checked on 2026-12-27.

| Source | Used for | Access | Terms | Coverage |
|---|---|---|---|---|
| MLB Stats API (statsapi.mlb.com) | The bundled 48-player sample | Public, no key, not officially documented | [MLB's notice](http://gdx.mlb.com/components/copyright.txt) allows individual, non-commercial, non-bulk use. Anything else needs MLB's written permission. | Sample seasons 1876 to 2026 |
| [Lahman Baseball Database](https://sabr.org/lahman-database/) (SABR) | The full import | Free CSV, SQL or Access download | The download page names no license. A [public copy](https://huggingface.co/datasets/NeuML/baseballdata/blob/main/README.md) lists CC BY-SA 3.0. Confirm the terms in your download before you publish. Negro Leagues data is licensed from Seamheads.com. | 1871 to 2025, version released January 2, 2026, updated yearly |
| Chadwick Bureau register | Optional. Links Lahman players to MLB photo ids | Free CSV on GitHub (chadwickbureau/register) | Read its license before use | |
| Retrosheet, through Chadwick's `retrosplits` and `retrosheet` repositories | The 2026 season | Free on GitHub | Retrosheet's notice, below | 2026, 1,472 players |
| Wikipedia | 40-man rosters, retirements, 2026 awards and All-Stars, about 305 players checked by hand | Public pages and API | CC BY-SA 4.0: credit Wikipedia and share changes alike | As of 2026-12-26 |
| Baseball-Reference | Only linked to, after the game ends | None | Its terms restrict automated access and reuse, so no page, picture or figure is copied | 22,859 players have a link |
| MLB headshots (img.mlbstatic.com) | Reveal photo | Loaded by the browser from MLB | MLB's copyright. Set `PHOTO_PROVIDER=none` before any public or commercial release without permission. | Not every player |

**Why Lahman for the full history:** one free, downloadable, yearly file set that covers batting, pitching, positions, awards and the postseason. The MLB notice rules out bulk use, so the API is not a fit for importing everyone.

## Leagues and divisions

- Division history in `data/teams.json` was read from MLB's team list for 1969, 1971, 1972, 1977, 1993, 1994, 1997, 1998, 2012, 2013 and 2026: the seasons on each side of a change. `tests/fixtures/divisions.json` keeps those lists, and a test compares every team against them. Seasons in between are filled in from the season before.
- There were no divisions before 1969.

## Rare feats and league leaders

- `data/feats.json` holds all-time lists of perfect games, four-homer games, and batting and pitching Triple Crowns, read from Wikipedia. They also work after a full import.
- For the 48 sample players, no-hitters, cycles and the seasons they led their league in home runs, batting average, stolen bases and strikeouts were read from Wikipedia's lists. Home runs, batting and stolen bases run through 2026. Strikeouts run through 2025, so that question is declined for a pitcher active in 2026. Stolen base leaders start in 1886.
- Each of the 48 was looked up on each list, so a No means he isn't on it. These lists were read through a page reader and spot-checked, not compared against a second source.
- After a full import, leaders in counting statistics are worked out from the season files. Batting titles, ERA titles, no-hitters and cycles are not in Lahman, so they are declined.

## The sample

- `data/sample/source-*.txt` holds the values as read. `npm run data:sample` rebuilds `players.json` and stops if any player's season rows don't add up to his official career totals (games are skipped for 11 pitchers whose American League seasons have no batting line).
- `source-extra.txt` holds birth dates, first and last games, shutouts, complete games and postseason pitching. Shutouts and complete games are checked against career totals, and World Series pitching against World Series years.
- Awards, positions, postseason games, birthplaces and dates were read from the same source but have no totals to check against.

- `source-roles.txt` holds games started by season and games started at DH, read on 2026-12-26. Starts are checked against each pitcher's career total.
- `tests/fixtures/real-players.json` holds David Ortiz, Edgar Martinez and Roberto Clemente. They are used in tests only.

## What Lahman supports

| Feature | Lahman table | Supported after an import |
|---|---|---|
| Starter, reliever, role changes | Pitching (`G`, `GS`) | Yes |
| Designated hitter games by season and team | Appearances (`G_dh`) | Yes, from 1973 |
| Whether he *started* a game at DH | None | No, declined |
| Birthplace | People (`birthCountry`, `birthState`) | Yes, where recorded |
| Names and nicknames | People (`nameFirst`, `nameLast`, `nameGiven`) | Yes. It has no Jr. or Sr. |
| Batting, pitching, positions, awards, All-Star seasons, Hall of Fame, postseason | Matching tables | Yes |
| Current team, league and division | None | No, declined |
| No-hitters, cycles, batting and ERA titles | None | No, declined |

A question Lahman can't support is declined for every player after an import, including the 48. Otherwise the answer would reveal which source the mystery player came from.

## Retrosheet transactions

- **What:** 101,594 rows, 1873 to November 2021 (a few dated 2022): trades, signings, drafts, waivers, releases, sales. The layout is documented at retrosheet.org/transactions/readme.txt.
- **Where from:** Retrosheet's own zip could not be downloaded from the build environment. The copy in `data/retrosheet/tran.csv` came from the public GitHub repository GrubHubGitTub/BaseballTradeTrees, which credits Retrosheet. Its columns match Retrosheet's documentation, and known careers were spot-checked. To use Retrosheet's original, replace the file and run the import again.
- **Coverage:** 16,846 of the 23,603 players have a history. It is complete enough for a No for 13,939 of them. Negro Leagues moves are mostly missing.
- **Terms:** the information used here was obtained free of charge from and is copyrighted by Retrosheet. Interested parties may contact Retrosheet at "www.retrosheet.org". Keep that statement visible. The app shows it in the footer.

## Chadwick register

MLB player ids, from github.com/chadwickbureau/register (December 2026), under the Open Data Commons Attribution License. It also gives each man's professional playing years, kept in `data/register/playing-years.csv` and used for active or retired. Nine Baseball-Reference ids that Lahman gives to two men were settled by the register's birth and debut years.

## Photos: StatMuse was looked at and not used

StatMuse's terms bar bots and scrapers without approval, bar storing its content, and limit use to personal, non-commercial purposes. Its API is paid, and using its output in a product offered to others needs a separate agreement. MLB's photos are used instead, by player id, for individual, non-commercial use. For a commercial launch, license photos from an agency or ask StatMuse for an enterprise agreement.

## Still needed from other sources

| Feature | Why Lahman isn't enough | Where it could come from |
|---|---|---|
| Starts at DH | It counts DH games, not starts | Retrosheet starting lineups, or the MLB Stats API |
| No-hitters and cycles | It has season totals, not games | Retrosheet game and play-by-play files, or a checked list |
| Batting and ERA titles | It has the totals but not the official winners, and the qualifying rules changed over time | A checked list of official winners |

None of these are connected yet. Check each source's terms first.

## The Lahman import of 2026-12-26

All 27 tables, 706,466 rows, seasons 1871 to 2025 (Hall of Fame votes to 2026): AllstarFull, Appearances, AwardsManagers, AwardsPlayers, AwardsShareManagers, AwardsSharePlayers, Batting, BattingPost, CollegePlaying, Fielding, FieldingOF, FieldingOFsplit, FieldingPost, HallOfFame, HomeGames, Managers, ManagersHalf, Parks, People, Pitching, PitchingPost, Salaries, Schools, SeriesPost, Teams, TeamsFranchises, TeamsHalf.

- Hall of Fame answers use Lahman's table. It was compiled before the January 2026 writers' election, so Carlos Beltrán and Andruw Jones are added from `data/hall-of-fame.json` (Wikipedia, confirmed on MLB.com). The imported table itself is unchanged.
- 712 players in the game have no usable birthplace, so those questions are declined for them.

## Known gaps

The first items describe the bundled sample. After an import, Lahman fills many of them, including triples, walks, Eckersley's games by team and league leaders in 1945.

- 1871 to 1875 National Association seasons are left out. MLB does not count that league.
- The sample has no 1800s postseason records, no stolen bases before 1886, no RBI for the 1882 and 1883 American Association, and no outfield games for five 1800s players. Those questions are declined, never answered No.
- Lahman has no current rosters. They come from Wikipedia and are only as fresh as the last `npm run status:refresh`. About 1,000 lesser-known players who played professionally in 2026 count as active without an individual check, so a quiet retirement can be missed.
- Not confirmed as active or retired: Jason Garcia, Jairo Asencio and Alex Wells. On a team or not is left open for three players on the restricted list.
- 744 players, mostly early or Negro Leagues, have no Baseball-Reference id on file.
- The sample's current teams are as of 2026-12-25. Trades and signings after that are not in it.
- Willie Mays's 1972 All-Star season is split between two clubs. It is the only award season in the sample that can't be matched to one team.
- `data/known-names.json` lists about 1,300 more real players by name only: award winners, career home run and strikeout leaders, and 2026 regulars.
- "Won a World Series" in the full import is Yes only with a postseason appearance for the champion. On the roster without one, it is declined.
- Triples and walks are not in the sample. A full import has them.
- Not supported in either: grand slams, on-base and slugging figures, trades, draft and college, height and weight, manager awards, relievers' awards, counts of World Series played, and statistics split by league.
- Babe Ruth's part in the 1917 combined no-hitter and Jackie Robinson's shared 1945 Negro American League home run lead are open to interpretation, so those questions are declined.
- Dennis Eckersley pitched 525 of his 1,071 games for Oakland, but the source lacks his other appearances in most seasons. "More than half his games for the Athletics" is declined as too close to settle.
