# Architecture

How Freelancer Trader works as of **v0.1.0** (December 2026), and why it is built this way. For the project's rules and vocabulary, see [AGENTS.md](../AGENTS.md).

v0.1 is unpackaged: it runs from the source folder with `pnpm dev`. [Towards v1](#towards-v1) lists what packaging has to solve.

## Overview

Two programs share one data format. The **extractor** runs once and turns a Freelancer install into a JSON file. The **app** runs in the browser and needs nothing but that file. There is no database. An optional third program, the [**bridge**](#the-bridge-appbridge), runs beside the game, serves the app and tells it the player's credits and current base.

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
- **Contraband**: the goods that `lawful` factions list under `scan_for_cargo` in `missions/faction_prop.ini`, stored per good as `scannedBy`. Unlawful factions list goods too, but to rob them. Data extracted before this rule has no `scannedBy`; the app then says contraband isn't known rather than calling everything legal.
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

**Hassle** ([`flights.ts`](../app/src/flights.ts)) is added on top: 15 s per jump and 30 s per docking by default, both adjustable. It stands for the chores around each flight and counts in every time the app shows, in profit per minute and in detours. Decay counts flying time only. A plain multiplier was considered and rejected: it slows every route by the same share, so it can't change their order.

## Planning

Three kinds of plan, all pure functions over the same inputs (`PlayerQuery`: base, open bases, hold, credits, goods to avoid, hassle). Each ends up as a `Route` ([`route.ts`](../app/src/route.ts)): legs in order, each with its cargo or empty, holding ids only so that it can cross to a worker and be saved.

**Cargo of a leg** ([`cargo.ts`](../app/src/cargo.ts)): one good per leg, sold at the next stop.

1. Units = the smaller of what fits in the hold and what the credits cover.
2. Units lost = what decays during the flight.
3. Profit = units left × sell price − units bought × buy price. A leg where nothing profits is flown empty.

On routes of several legs, what one sale brings pays for the next load.

**Single trades** ([`trades.ts`](../app/src/trades.ts)): every good sold at an open base, against every other open base that buys it for more. Sorted by profit per trip, the shorter trip first on a tie, or by profit per minute. Minutes include the flight to the buy base.

**Loops** ([`loops.ts`](../app/src/loops.ts)): every loop of two or three open bases, by profit per minute of its first lap.

- The approach is shown but not counted, since it is flown once.
- With limited credits the starting stop matters. A loop counts once, from the stop where the first lap earns most, or the closest one on a tie. "Must include my base" starts it there.
- A loop of three is dropped when one of the pairs inside it earns more per minute.
- Loops through the same systems in the same order are folded under the best of them.

Because each load depends on the credits left by the one before, loops can't be solved leg by leg; all of them are tried. Most are skipped early, when even unlimited credits wouldn't beat a pair inside them. With all 161 bases open the search takes 0.1 to 0.6 s, longest when credits are short, so it runs in a worker (`loops-worker.ts`, `loop-search.ts`) that answers only the latest question. A test compares the result with trying every loop.

**Go to** ([`go-to.ts`](../app/src/go-to.ts)): the way to a destination directly, and with one and two stops added. Each is the most profitable whose detour stays within the player's limit; one with more stops is shown only if it earns more. The way back is planned the same way, with its own limit and the credits earned on the way there. The destination counts as open whatever the access page says.

## The app (`app/src/`)

`main.ts` loads the data, holds the state and wires the pages together. A change to a setting saves it, works the plans out again and redraws them as HTML strings.

Pages are chosen by the address, so the browser's back button works:

| Address | Page | Module |
|---|---|---|
| (none) | Plans: maps of the picked leg on the left; the route being flown, the best plan and the list on the right | `planner-page.ts` |
| `#bases` | Which factions and systems are open to the player | `access-page.ts` |
| `#goods` | Which goods the player will carry, with contraband and perishables labelled | `goods-page.ts` |
| `#history` | The routes the player chose to fly | `history-page.ts` |
| `#maps`, `#maps/li01` | Every system's map, with search | `maps-page.ts` |

| Module | Role |
|---|---|
| `state.ts` | The player's choices, saved in localStorage per data source, including migration of older saves |
| `logbook.ts` | The flown routes and the legs done, saved under their own localStorage key |
| `route-card.ts`, `leg-maps.ts` | A route as figures and leg rows; the maps of one leg |
| `picker.ts` | The searchable grouped list behind the base and ship fields |
| `search.ts` | Matching that ignores accents and word order, and the closest place to a query |
| `system-map.ts` | Draws a system as SVG, with a trip and pins on it; also the thumbnails |
| `labels.ts` | Moves map labels apart |
| `map-cards.ts`, `navigation-mode.ts`, `tiles.ts` | Map with its caption; the full-screen view; the largest tiles that fit it |
| `groups.ts` | Reads a faction's kind and a system's region from their ids |
| `place-icons.ts`, `ui-icons.ts` | Drawn icons |

**Access** is two independent lists: factions (does their reputation let you dock?) and systems (can you get there?). A base is open when both its faction and its system are ticked, or when you are docked at it.

**Flown routes**: "Fly this" keeps a copy of the route as it was, so later changes to credits or base don't alter it. One is on screen at a time; starting another sets it aside in the history. A loop stays open after its last leg, and "Fly another lap" loads it afresh for the credits in the top bar.

## Decisions

| Decision | Reason |
|---|---|
| Read the player's own install | No licensed vanilla dataset exists, and it works for mods too. The result may be kept in the repo: the owner's decision of 22 December 2026, on the understanding that the game's owner no longer pursues it |
| Rank by profit per trip | The player's choice. It is also the firmer figure, since flight times are modelled |
| Rank loops by profit per minute | They are repeated, and per lap the longest loop nearly always wins |
| At most three stops in a loop | The player's choice. More stops rarely pay per minute, and are tiring to fly |
| One good per leg, sold at the next stop | Mixed loads make the search much larger and the instructions harder to follow. It misses some plans when credits don't fill the hold |
| Plans can't be edited stop by stop | The player's choice: the app proposes, the player picks. To be revisited if it feels too rigid |
| A ranked list and a row of legs, not a tree of options | Each stop has dozens of onward trades |
| Faction × system access, not a list of bases | Reputation and story progress change separately; ticking bases one by one mixed them up |
| No UI framework | Three pages over one pure function; a framework would cost more than it gives |
| Maps drawn from game data, not wiki screenshots | The screenshots vary in quality and aren't ours to ship. Their links stay in [wiki-system-maps.md](wiki-system-maps.md), unused |
| Drawn symbols for most factions | The game has no logo for them |
| Own list for the base and ship fields | The browser's drop-down covered the screen and couldn't be searched |
| "Sample data" tag | Invented prices must never pass for real ones |

## The bridge (`app/bridge/`)

Runs on the game computer beside a single-player game, and serves the app over the home network on port 4710. It only reads. For now it is for one player, not for distribution. The terms are defined in [CONTEXT.md](../CONTEXT.md).

**Tested only against a made-up game so far**, not yet on Windows with the real one.

| Module | Role |
|---|---|
| `main.ts` | Starts it, looks at the game twice a second, prints what it sees |
| `watcher.ts` | Follows the game from closed to live and reads the player's record; all addresses are here |
| `windows.ts` | Finds the game and reads its memory through Windows, using koffi. The only file that needs Windows |
| `server.ts` | Serves the built app, and `/api/live`: a stream with the current state, then each change |
| `simulated-game.ts` | A made-up game for tests and for work without the game |

In the app, `live.ts` decides what the game may fill in, and `live-link.ts` shows it. [`live-state.ts`](../app/src/live-state.ts) is the contract between the two programs.

- **What it reads**: `Players`, which `Server.dll` exports at `0xB0260`, starts with a pointer to the player's record. In it are the ship at `0x264`, credits at `0x31C`, system at `0x3E0`, base at `0x3EC` and last base at `0x3F0`, as in [FLHook's headers](https://github.com/DiscoveryGC/FLHook/blob/master/Source/FLHookPluginSDK/headers/FLCoreServer.h). The place is fixed by the file, so nothing has to be searched for.
- **Known versions only**: it goes by the SHA-256 of `Freelancer.exe` and `Server.dll`, not by version numbers. The HD Edition's exe reports 1.0.1223.11, the number of the unpatched game.
- **Online it stays idle**, because the server library that holds the record then runs elsewhere. Reasoned, not tried.
- **When a game loads**, the record's credits must match the screen's before it is trusted.
- **Bases are numbers**, a hash of the nickname that `game-id.ts` computes.
- **Current base** is the last base docked at, even in flight. At a base the data doesn't have, such as a story base, the app keeps the base it had, no longer marked live.
- **Live values win.** Typing over one pins it until "Go live". When the game or the bridge stops, the last values stay, marked as last known.
- **Landing at the end of the next leg ticks it off**, with an undo. Landing elsewhere changes nothing, nor does loading another save. It also works for a landing while the page was closed.
- **Settings and flown routes stay in each browser**, so each screen has its own.
- **Other websites can't read it**: it sends no CORS headers. During development, Vite passes `/api` on to the bridge.

### What the tests in the game showed

On the player's PC, on 22 December 2026, with [`tools/windows-test/`](../tools/windows-test/game-test.ps1):

- **Autosaves happen on take-off, not on landing**, and at story missions. A save therefore can't tell the app where the player has just landed.
- **Saves are plain text**, with credits, system, base, ship, cargo, reputation and visited objects.
- **The credits address in `Freelancer.exe` (`0x673364`) is the screen's copy.** With 702 real credits and 4,702 written there, the game allowed a purchase, then set the balance to 0.
- **Writing credits works when the record and that copy are written together.** The changes held through purchases and are in the game's own saves.
- **Base in the record says where the player is docked.** It went to 0 at take-off, and to the new base about 5 seconds after landing. The screen's docked flag (`0x673560`) also changes when nobody has landed.
- **The "single player" flag (`0x67334C`) can't be trusted**: it read 1 in the first test and 0 in the second, all single player.

## Planned: loans

Agreed on 22 December 2026, **not built**. Cargo has to be found in memory first, to tell a sale of the financed goods from any other income.

- **The bridge owns the loan**: it keeps the records in its own folder, checks the limits and repays by itself, because the app's page may be closed when the player sells.
- **Borrowing and repaying need a code** shown in the bridge's window, entered once per device. Reading needs none. The bridge offers "borrow" and "repay", never "set credits".

**Loans** let the player fill the hold when short of credits:

- Only the shortfall for one leg, one at a time. The first sale repays it and the rest pays for the next load; if that falls short, the player can borrow again. It is taken with a click while docked at the buy base, and capped relative to the player's own credits (5× to start with).
- Interest is a flat 10% of the amount borrowed, adjustable. The app borrows only when that raises the profit, and shows profit after interest.
- A "Count a loan" switch, off by default, ranks plans by profit after interest and shows the amount to borrow.
- Any sale of the financed goods, at any base, repays the loan first. A shortfall stays owed without further interest and blocks new loans. The player can repay early.
- A loan follows the save: reloading to before it cancels it, and reloading to a point where it was open restores it.

## Tests

`pnpm test` runs Vitest over the logic: trades, loops, ways to a destination, the logbook, travel, saved settings, search, map labels, tile layout, the bridge and the extractor. The bridge runs against a made-up game, so `windows.ts` is not covered. The extractor runs against `scripts/fixtures/mini-install/`, a tiny invented install. The interface has no automated tests and is checked by hand in the browser.

Prices were checked against darkstat's published vanilla figures for three trades, and all three match: Engine Components at 825 and 1,050, Alien Organisms at 2,000.

## Known limits

- Flight times and decay are models, not measured in the game.
- Hassle counts the fewest jumps between two systems, which can differ from the jumps on the fastest path.
- Paths ignore nebulae and asteroid fields that slow you down, obstacles, hostile space, and whether you have discovered a jump hole.
- Paths may cross systems the player has unticked. Access only decides where you trade.
- Only text INI files are read. An original-disc install uses the binary BINI format, which stops the extractor with a clear error.
- With live credits, the money spent on a load is gone from the plans until it is sold, since the bridge doesn't read cargo yet. The route being flown keeps its own figures.
- Prices are treated as fixed. A mod with a changing economy would need another approach.

## Towards v1

What packaging has to deal with. Nothing here is decided yet.

- **Running it** needs Node, pnpm and a terminal, both for the app and for the extraction.
- **A build contains game data.** `pnpm build` copies all of `public/data/` into `dist/`, including `universe.json` and the icons, which come from the HD Edition mod's install. Whether a version for other people ships them or lets each player extract their own is to be decided.
- **Extraction** runs in Node because it reads a folder on disk. A packaged app needs a way to pick that folder.
- **Settings** live in the browser, tied to the address the app is opened from. Another address or browser starts afresh.
- **Original-disc installs** need BINI support.
