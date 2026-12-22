# Architecture

How Freelancer Trader works as of **v0.1.0** (December 2026), and why it is built this way. For the project's rules and vocabulary, see [AGENTS.md](../AGENTS.md).

v0.1 is unpackaged: it runs from the source folder with `pnpm dev`. [Towards v1](#towards-v1) lists what packaging has to solve.

## Overview

Two programs share one data format. The **extractor** runs once and turns a Freelancer install into a JSON file. The **app** runs in the browser and needs nothing but that file. There is no server and no database.

```
Freelancer install                 app/public/data/                  browser
(INI, DLL, UTF files)
        │                          universe.json ──┐
        └── pnpm extract ────────▶ icons/*.png  ──┼─ fetch ──▶  app ◀──▶ localStorage
            app/scripts/           sample.json  ──┘             app/src/  (player's choices)
                                   (fallback)
```

This works because vanilla prices are fixed: selling a load doesn't lower the price, so everything can be worked out ahead of time. A new extraction is only needed after a mod changes the game.

## The data format

`Universe` in [`app/src/types.ts`](../app/src/types.ts) is the contract between the two programs. The extractor produces it, the app consumes it, and nothing else about the game crosses over. To support a mod or another data source, produce this shape.

| Part | Holds |
|---|---|
| `systems`, `connections` | Star systems, and which ones a gate or hole links |
| `factions`, `bases` | Who owns each base, where it is, planet or station |
| `commodities`, `market` | Goods, and the price of each at each base, with whether the base also sells it |
| `ships` | Ships on sale, with their cargo hold |
| `travel` | Seconds between every pair of bases, as one flat matrix |
| `map` | Positions of docks, lane rings, gates, holes, planets and suns, plus nebulae and asteroid fields |

`ships`, `travel` and `map` are optional. The invented `sample.json` has no `travel` table, and the app then estimates times from the number of jumps.

From the HD Edition v0.8 install: 53 systems, 161 trading bases, 44 factions, 38 commodities, 1,795 prices, 30 ships. The file is about 500 KB.

## The extractor (`app/scripts/`)

`extract.ts` is the command line; `lib/universe.ts` does the work. Node runs the TypeScript directly, with no dependencies. It writes only to `app/public/data/`, never to the install.

| Module (`lib/`) | Role |
|---|---|
| `files.ts` | Finds files ignoring case and with backslashes, as Windows does |
| `ini.ts` | Parses text INI files, where sections and keys repeat |
| `strings.ts` | Reads display names from the string tables inside the game's DLLs |
| `utf.ts` | Reads UTF containers, the game's format for models and textures |
| `image.ts` | Decodes TGA pictures, crops them, encodes PNG |
| `zones.ts` | Turns a 3D zone into the ellipse it covers seen from above |
| `faction-art.ts` | Cuts the faction emblems out of the news pictures |

### Where each figure comes from

- **Files**: every path is read from `EXE/freelancer.ini`, because mods move files.
- **Price**: `goods.ini` base price × the base's multiplier in the market files (7th field of `MarketGood`), rounded. The base sells the good when both its stock fields are above zero; it buys everything it lists.
- **Bases**: a base counts only if its system has an object the player can dock at, meaning an archetype with a `berth` or `ring` docking point. This drops 17 asteroid miners and story bases whose absurd prices (water bought at 10×) would top every ranking. The owner is that object's `reputation`.
- **Decay**: a perishable good loses one unit every `hit_pts / decay_per_second` seconds, whatever the stack size. In vanilla: Alien Organisms and Luxury Food every 100 s, MOX every 200 s.
- **Ships**: bases sell packages, and package → hull → ship goes through `goods.ini`. The hold is `hold_size` in `shiparch.ini`.
- **Commodity icons**: the TGA inside each good's `item_icon` file.
- **Emblems**: the game draws only the four nations' flags and the Blood Dragons' emblem, in `newsvendor.txm`. Police and military get their nation's flag. A scan of every texture name in the install found no other logos.

The research behind these rules, with sources, is in [research/commodity-price-data.md](research/commodity-price-data.md).

## Flight times (`app/src/travel.ts`)

Both programs use this module: the extractor to fill the `travel` table, the app to trace a trip on the maps.

The map becomes a graph whose points are docks, lane rings, gates and holes. You can cruise straight between any two points of a system, ride a lane between any two of its rings, and jump from a gate or hole to its partner. Dijkstra's algorithm gives the fastest path.

| Step | Value |
|---|---|
| Cruise | 300 m/s |
| Trade lane | 2,000 m/s, plus 10 s to enter |
| Jump | 15 s |
| Docking | 20 s |

These are the defaults of FLCompanion, an older route tool, and have not been timed in the game.

## Ranking (`app/src/routes.ts`)

`findRoutes(universe, query)` is a pure function. For every good sold at an open base, and every other open base that buys it for more:

1. Units = the smaller of what fits in the hold and what the credits cover.
2. Units lost = what decays during the flight from buying to selling.
3. Profit = units left × sell price − units bought × buy price. Trades that don't profit are dropped.
4. Sort by profit per trip, the shorter trip first on a tie, or by profit per minute if the player prefers. Minutes include the flight to the buy base.

Each route is a single buy and a single sale. Chains of trades are not searched.

## The app (`app/src/`)

`main.ts` loads the data, holds the state and wires the pages together. A change to a setting saves it, recomputes the routes and redraws the results as HTML strings. Ranking all 38,000 or so profitable trades, with every base open, takes about 20 ms, so nothing is cached.

Pages are chosen by the address, so the browser's back button works:

| Address | Page | Module |
|---|---|---|
| (none) | Trades: maps of the picked trip on the left, best trade and list on the right | `main.ts` |
| `#bases` | Which factions and systems are open to the player | `access-page.ts` |
| `#maps`, `#maps/li01` | Every system's map, with search | `maps-page.ts` |

| Module | Role |
|---|---|
| `state.ts` | The player's choices, saved in localStorage per data source, including migration of older saves |
| `picker.ts` | The searchable grouped list behind the base and ship fields |
| `search.ts` | Matching that ignores accents and word order, and the closest place to a query |
| `system-map.ts` | Draws a system as SVG, with a trip and pins on it; also the thumbnails |
| `labels.ts` | Moves map labels apart |
| `map-cards.ts`, `navigation-mode.ts`, `tiles.ts` | Map with its caption; the full-screen view; the largest tiles that fit it |
| `groups.ts` | Reads a faction's kind and a system's region from their ids |
| `place-icons.ts`, `ui-icons.ts` | Drawn icons |

**Access** is two independent lists: factions (does their reputation let you dock?) and systems (can you get there?). A base is open when both its faction and its system are ticked, or when you are docked at it.

## Decisions

| Decision | Reason |
|---|---|
| Read the player's own install | No licensed vanilla dataset exists, and game data isn't ours to publish |
| Rank by profit per trip | The player's choice. It is also the firmer figure, since flight times are modelled |
| Faction × system access, not a list of bases | Reputation and story progress change separately; ticking bases one by one mixed them up |
| No UI framework | Three pages over one pure function; a framework would cost more than it gives |
| Maps drawn from game data, not wiki screenshots | The screenshots vary in quality and aren't ours to ship. Their links stay in [wiki-system-maps.md](wiki-system-maps.md), unused |
| Drawn symbols for most factions | The game has no logo for them |
| Own list for the base and ship fields | The browser's drop-down covered the screen and couldn't be searched |
| "Sample data" tag | Invented prices must never pass for real ones |

## Planned: linking to the running game

Agreed on 22 December 2026, **not built**. The terms are defined in [CONTEXT.md](../CONTEXT.md). A test on the player's Windows PC comes first ([`tools/windows-test/`](../tools/windows-test/game-test.ps1)), then live values, then loans.

A **bridge** runs on the game computer, single player only, and serves the app over the home network. It refuses to run on a game version it doesn't recognise. For now it is for one player, not for distribution.

| Source | Gives | Limit |
|---|---|---|
| Save files (HD Edition writes them as plain text) | Base, system, ship, cargo, reputation, visited places | Only as fresh as the last save; whether every landing saves is untested |
| Game memory, at the [addresses flair found](https://github.com/biqqles/flair/blob/master/flair/hook/process/__init__.py) for v1.1 | Credits, docked or in space | Untested on HD Edition; writing may change only the display |

- **First version** fills in credits and current base. Ship, cargo, reputation and systems follow.
- **Current base** is the last base docked at, even in flight.
- **Live values win**, marked as live. Typing pins a field until the player goes back to live. When the game closes, the last values stay, marked stale.

**Loans** let the player fill the hold when short of credits:

- Only the shortfall for the chosen trade, one at a time, taken with a click while docked at the buy base, and capped relative to the player's own credits (5× to start with).
- Interest is a flat 10% of the amount borrowed, adjustable. The app borrows only when that raises the profit, and shows profit after interest.
- Any sale of the financed goods, at any base, repays the loan first. A shortfall stays owed without further interest and blocks new loans. The player can repay early.
- A loan follows the save: reloading to before it cancels it, and reloading to a point where it was open restores it.

## Tests

`pnpm test` runs Vitest over the logic: ranking, travel, saved settings, search, map labels, tile layout and the extractor. The extractor runs against `scripts/fixtures/mini-install/`, a tiny invented install. The interface has no automated tests and is checked by hand in the browser.

Prices were checked against darkstat's published vanilla figures for three trades, and all three match: Engine Components at 825 and 1,050, Alien Organisms at 2,000.

## Known limits

- Flight times and decay are models, not measured in the game.
- Paths ignore nebulae and asteroid fields that slow you down, obstacles, hostile space, and whether you have discovered a jump hole.
- Paths may cross systems the player has unticked. Access only decides where you trade.
- Only text INI files are read. An original-disc install uses the binary BINI format, which stops the extractor with a clear error.
- Prices are treated as fixed. A mod with a changing economy would need another approach.

## Towards v1

What packaging has to deal with. Nothing here is decided yet.

- **Running it** needs Node, pnpm and a terminal, both for the app and for the extraction.
- **A build contains the player's game data.** `pnpm build` copies all of `public/data/` into `dist/`, including `universe.json` and the icons. A version for other people must leave them out and let each player extract their own.
- **Extraction** runs in Node because it reads a folder on disk. A packaged app needs a way to pick that folder.
- **Settings** live in the browser, tied to the address the app is opened from. Another address or browser starts afresh.
- **Original-disc installs** need BINI support.
