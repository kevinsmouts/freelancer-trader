# Where to get Freelancer commodity price data

Research notes, December 2026. Question: where can this project get, per base, which commodities are sold or bought and at what price, plus the map data needed to estimate travel time?

Conventions: every claim links to where it was checked. **Unverified** marks claims I could not confirm at a primary source. "1.0 data" means the original disc's DATA files (file version 1.0.1223.11) as converted to text in [Makeshift/freelancer_binis](https://github.com/Makeshift/freelancer_binis) ([Readme](https://github.com/Makeshift/freelancer_binis/blob/master/Readme.md)). I read those files to check formats and counts but did not copy them into this repo.

**Status (v0.1.0):** the extractor recommended below is built, map data and travel times included, except for reading BINI files. How it works today: [architecture.md](../architecture.md).

## Summary and recommendation

**Build on the game's own data files, read from the player's own install.** The rest is reference material.

- Everything the app's `Universe` shape (`app/src/types.ts`) needs is in a handful of INI files: base prices in `goods.ini`, per-base multipliers and sell/buy flags in `market_commodities.ini`, volumes in `select_equip.ini`, and systems, bases, jump gates and trade lanes in `universe.ini` plus one file per system. The price at a base is `goods.ini price × MarketGood multiplier`. Four independent parsers agree on this ([flint](https://github.com/biqqles/flint/blob/master/flint/routines.py), [Librelancer](https://codeberg.org/Librelancer/Librelancer/src/branch/main/src/LibreLancer.Data/GameItemDb.cs), [FLCompanion](https://github.com/dsyalex/FLCompanion/blob/master/Datas.cpp), [darkstat](https://darklab8.github.io/fl-data-vanilla/st/trade_deals.html) output).
- Vanilla files are in the BINI binary format. The format is small and fully documented in [Bas Westerbaan's spec](http://blog.w-nz.com/uploads/bini.pdf): a 12-byte header, sections, entries, typed values, and a string table. A decoder is roughly 60 lines ([flint's is 60](https://github.com/biqqles/flint/blob/master/flint/formats/bini.py)). Writing one in TypeScript, next to the existing app, is cheaper than taking on a dependency. Text INIs (from mods or converted installs) must also be accepted. Tell the two apart by the `BINI` magic bytes ([flint `is_bini`](https://github.com/biqqles/flint/blob/master/flint/formats/bini.py)).
- No community site offers a clean, licensed, downloadable vanilla dataset. [darkstat's vanilla build](https://darklab8.github.io/fl-data-vanilla/) is the best published data and already computes route times. Use it as a **test oracle** to check our numbers by hand, not as a data source. Its code license forbids processing by AI tools (see §2), so agents working in this repo should not read its source.
- Use [FLCompanion](https://github.com/dsyalex/FLCompanion) as the reference for the travel-time model (cruise speed, lane speed, jump and dock delays, see §1.6). It is the only open-source vanilla tool that does exactly this project's job. It is CC BY-NC-SA, so read it for ideas and don't copy its code.

**Concrete first step:** write `extract` (TypeScript, Node) that takes a path to a Freelancer install, finds files through `EXE/freelancer.ini` `[Data]`, decodes BINI or text INI, and writes `app/public/data/universe.json` with commodities (nickname, base price, volume), bases (nickname, system, faction from the system file's `reputation`) and market entries (price = base price × multiplier, `sells` = min and max stock > 0). Use nicknames as display names at first, since real names need the resource DLLs (§1.7). Check it against three darkstat vanilla figures: Engine Components sell for 825 at `bw03_01_base` and 1050 at `bw04_02_base`, and Alien Organisms for 2000 at `br03_02_base` ([darkstat trade deals](https://darklab8.github.io/fl-data-vanilla/st/trade_deals.html)). I reproduced all three from the 1.0 data with the formula above. Map data (positions, lanes, gates) is the second step.

## 1. The game's data files

### 1.1 Which files, where

`EXE/freelancer.ini` is the index. It "points to and determines load order of typed INI files", and its `[Data]` section has `goods`, `markets`, `universe` and `equipment` keys, each a path relative to the data folder ([Starport: freelancer.ini](https://the-starport.com/wiki/ini-editing/hardcoded-inis/exe/freelancer.ini)). Parsers resolve paths this way rather than hard-coding them: [flint `generate_index`](https://github.com/biqqles/flint/blob/master/flint/paths.py), [Librelancer `FreelancerIni.cs`](https://codeberg.org/Librelancer/Librelancer/src/branch/main/src/LibreLancer.Data/Schema/FreelancerIni.cs), and FLCompanion's `LoadFiles(..., L"markets")` ([Datas.cpp](https://github.com/dsyalex/FLCompanion/blob/master/Datas.cpp)). Mods can add or move files, so the extractor should do the same.

| Data | File (vanilla) | Source |
|---|---|---|
| Base price of each good | `DATA/EQUIPMENT/goods.ini` `[Good]` `price` | [Starport: goods](https://the-starport.com/wiki/ini-editing/typed-inis/goods); present in [1.0 data](https://github.com/Makeshift/freelancer_binis/tree/master/fl_release/DATA/EQUIPMENT) |
| Per-base multipliers, sell/buy | `DATA/EQUIPMENT/market_commodities.ini` `[BaseGood]` | [Starport: markets](https://the-starport.com/wiki/ini-editing/typed-inis/markets) (also lists `market_misc.ini`, `market_ships.ini` for equipment and ships) |
| Commodity volume, decay | `DATA/EQUIPMENT/select_equip.ini` `[Commodity]` `volume`, `decay_per_second` | 1.0 data. The Starport [equipment page](https://the-starport.com/wiki/ini-editing/typed-inis/equipment) documents `[Commodity]` but doesn't name the file. Resolve it through `freelancer.ini` `equipment` entries |
| Systems, bases | `DATA/UNIVERSE/universe.ini` `[system]`, `[Base]` | [Starport: universe](https://the-starport.com/wiki/ini-editing/typed-inis/universe) |
| Objects in a system (docks, gates, holes, lane rings, positions) | `DATA/UNIVERSE/SYSTEMS/<SYS>/<sys>.ini`, e.g. `LI01/li01.ini` | [Starport: system](https://the-starport.com/wiki/ini-editing/typed-inis/system) |
| Per-base room/info file | `DATA/UNIVERSE/SYSTEMS/<SYS>/BASES/<base>.ini` | [Starport: universe `file`](https://the-starport.com/wiki/ini-editing/typed-inis/universe); 1.0 data |

The paths in `AGENTS.md` are right. Case differs between installs (`EQUIPMENT` vs `Equipment`), and flint has a helper for exactly that ([`fix_path_case`](https://github.com/biqqles/flint/blob/master/flint/paths.py)). Matching should be case-insensitive.

Counts in the 1.0 data, from my own parse: 178 `[BaseGood]` blocks, 1,994 `MarketGood` lines, 38 distinct commodities traded, 53 systems and 197 bases in `universe.ini`.

### 1.2 BINI format

Confirmed: vanilla INIs are binary ("BINI"). Modders decompress them to edit them ([Starport BINI thread](https://the-starport.com/forums/topic/406/bini-format/11); [skeeto/binitools README](https://github.com/skeeto/binitools)). Layout, from [Westerbaan's spec (2004)](http://blog.w-nz.com/uploads/bini.pdf), matching [flint's reader](https://github.com/biqqles/flint/blob/master/flint/formats/bini.py):

- Header, 12 bytes: magic `BINI`, `int32` version (1), `int32` string-table offset.
- Sections run until the string-table offset. There is no section count. Section: `int16` name offset into the string table, `int16` entry count.
- Entry: `int16` name offset, `uint8` value count.
- Value: `uint8` type (1 = int32, 2 = float32, 3 = string, stored as an `int32` offset into the string table), then 4 bytes of data.
- String table: NUL-terminated strings, addressed by byte offset. flint decodes them as cp1252 and lower-cases them.
- Little-endian is implied by flint's `struct` defaults on x86 and isn't stated in the spec (**unverified** for other platforms; use explicit little-endian reads).

The game also accepts text INIs. FLCompanion supports "the Freelancer SDK (decompressed files)" ([README](https://github.com/dsyalex/FLCompanion/blob/master/ReadMe.txt)). In the BINI thread, adoxa says his BINI/TINI tools "can convert every vanilla binary file to text and back again" ([thread](https://the-starport.com/forums/topic/406/bini-format/11)). Text parsing must handle `;` comments, repeated sections and repeated keys (`MarketGood` repeats within one `[BaseGood]`).

### 1.3 MarketGood line format

Documented syntax ([Starport: markets](https://the-starport.com/wiki/ini-editing/typed-inis/markets)):

```
[BaseGood]
base = <base nickname>
MarketGood = <good nickname>, <rank:int>, <rep:float>, <min stock:int>, <max stock:int>, <flag:bool>, <multiplier:float>
```

Real 1.0 lines, also quoted by StarTrader ([Starport post 5072](https://the-starport.com/forums/post/5072), reposted on [KLGS](https://klgs.forumactif.org/t115-commodities-and-bases)):

```
base = Li01_02_base            ; Pittsburgh, sells Boron
MarketGood = commodity_boron, 0, -1, 150, 500, 0, 1
base = Br01_02_base            ; Southampton Shipyard, buys Boron only
MarketGood = commodity_boron, 0, -1, 0, 0, 1, 5.5
```

| # | Field | Meaning | Sources |
|---|---|---|---|
| 1 | good | `[Good]` nickname from goods.ini | all |
| 2 | rank | Minimum player level to buy. Starport: "By default, this only works in SP." | [Starport](https://the-starport.com/wiki/ini-editing/typed-inis/markets), [FLCompanion comment](https://github.com/dsyalex/FLCompanion/blob/master/Datas.cpp) |
| 3 | rep | Minimum reputation to buy, from -1 (any) to 1. StarTrader notes 1 blocks everyone. | [Starport](https://the-starport.com/wiki/ini-editing/typed-inis/markets), [post 5072](https://the-starport.com/forums/post/5072) |
| 4, 5 | min / max stock | Stock limits were never implemented, but **the base sells the good only if both are positive** | [Starport](https://the-starport.com/wiki/ini-editing/typed-inis/markets), [flint `sold = not (min_stock == 0 or max_stock == 0)`](https://github.com/biqqles/flint/blob/master/flint/routines.py), [Librelancer `ForSale = Max > 0`](https://codeberg.org/Librelancer/Librelancer/src/branch/main/src/LibreLancer.Data/GameItemDb.cs) |
| 6 | flag | Sources disagree on what it means. FLCompanion treats 1 as "buy only". Starport says 1 hides the good from the news ticker. Librelancer calls it `Preserve` ("Only for equipment"). In the 1.0 data it is always 1 when stock is 0,0 and 0 when stock is 150,500 (1,150 and 844 lines), so it carries no extra information for vanilla. | [FLCompanion](https://github.com/dsyalex/FLCompanion/blob/master/Datas.cpp), [Starport](https://the-starport.com/wiki/ini-editing/typed-inis/markets), [Librelancer MarketGood.cs](https://codeberg.org/Librelancer/Librelancer/src/branch/main/src/LibreLancer.Data/Schema/Goods/MarketGood.cs); counts from 1.0 data |
| 7 | multiplier | "Price multiplier applied to the item's value as listed in a goods entry" | [Starport](https://the-starport.com/wiki/ini-editing/typed-inis/markets) |

StarTrader's prose explanation of fields 5 and 6 contradicts his own examples ([post 5072](https://the-starport.com/forums/post/5072)). Go by the code and the data, not that post.

**Sells vs buys-only:** use stock > 0. Don't use the flag. Every listed base buys the good. A base that sells it also buys it back at the same price ([flint `bought_at` merges sold-at](https://github.com/biqqles/flint/blob/master/flint/entities/goods.py); FLCompanion sets `m_buy = m_sell = price` for sellers).

**Price formula:** `price_at_base = goods.ini price × multiplier`. flint rounds with `int(round(...))`. Librelancer truncates with `(ulong)(price * multiplier)` ([GameItemDb.cs](https://codeberg.org/Librelancer/Librelancer/src/branch/main/src/LibreLancer.Data/GameItemDb.cs)). FLCompanion keeps a float. The game's own rounding is **unverified**. Multipliers in the 1.0 data run from 0.0013 to 100, so rounding can matter for cheap goods.

**Unlisted goods:** a base reportedly buys a commodity it doesn't list at the nominal `goods.ini` price. StarTrader says so ([post 5072](https://the-starport.com/forums/post/5072)). Librelancer's reimplementation does this too: `GetUnitPrice` falls back to `Good.Ini.Price` ([Base.cs](https://codeberg.org/Librelancer/Librelancer/src/branch/main/src/LibreLancer.Data/GameData/World/Base.cs), used in [BasesidePlayer.cs](https://codeberg.org/Librelancer/Librelancer/src/branch/main/src/LibreLancer/Server/BasesidePlayer.cs)). I couldn't confirm it against the original binary (**unverified**). The app's `MarketEntry` list leaves these out today. They rarely matter because listed buyers usually pay more, but the extractor could emit them.

`goods.ini` also has `good_sell_price`, `bad_buy_price`, `bad_sell_price` and `good_buy_price` for commodities. They only set the colour of the good/bad-deal dot in the trade screen, plus the infocard's "in demand" list ([Starport: goods](https://the-starport.com/wiki/ini-editing/typed-inis/goods)). They don't affect the price.

### 1.4 Are vanilla prices static?

Yes, as far as the sources go:

- Wikipedia says the galaxy is static and "commodity prices remain fixed", citing Eurogamer (Rob Fahey, 2003) and Computer Gaming World (May 2003). Chris Roberts's planned fluctuating economy was cut ([Wikipedia](https://en.wikipedia.org/wiki/Freelancer_(video_game))). I didn't open the cited reviews (**secondary**).
- The data model has no state that could move: stock fields are unimplemented ([Starport](https://the-starport.com/wiki/ini-editing/typed-inis/markets)). Librelancer's sell handler credits `count × unitPrice` and changes nothing else ([BasesidePlayer.cs](https://codeberg.org/Librelancer/Librelancer/src/branch/main/src/LibreLancer/Server/BasesidePlayer.cs)). That is a reimplementation, not the original.
- **Caveat: `price_variance`.** The engine honours an optional `price_variance` key in a base file's `[BaseInfo]`. On each landing it picks a random factor between `1 − v` and `1 + v` per good, and multiplayer servers may kick players over the resulting price mismatch ([Starport post 26167](https://the-starport.com/forums/post/26167), [post 430](https://the-starport.com/forums/post/430)). None of the 182 vanilla 1.0 base files contain the key (my grep of [the dump](https://github.com/Makeshift/freelancer_binis/tree/master/fl_release/DATA/UNIVERSE/SYSTEMS)). The extractor should still check for it and warn when a mod uses it.
- Whether patch 1.1 or other official patches changed any market values is **unverified**. The 1.0 data I checked is the disc version. Read the player's patched install rather than a bundled copy.

### 1.5 Commodities: volume and decay

In the 1.0 `select_equip.ini`, every tradeable `commodity_*` has `volume = 1`. The `rm_*` mission cargo has volume 0. Three goods decay: `commodity_alien_organisms`, `commodity_luxury_food` and `commodity_mox_fuel` (`decay_per_second = 1`) (my parse of the [1.0 data](https://github.com/Makeshift/freelancer_binis/blob/master/fl_release/DATA/EQUIPMENT/select_equip.ini)). Volume becomes significant in mods: darkstat added "prices per volume" because that better reflects Discovery ([darkstat README](https://github.com/darklab8/fl-darkstat/blob/master/README.md)). Decay matters for long routes. darkstat's vanilla infocard for Alien Organisms reads "HIGHLY PERISHABLE" ([darkstat commodities](https://darklab8.github.io/fl-data-vanilla/st/commodities.html)).

### 1.6 Map data for travel time

- `universe.ini` `[system]` gives `nickname`, `file` and `pos` (a 2-D position on the universe map). `[Base]` gives `nickname`, `system`, `strid_name` and `file` ([Starport: universe](https://the-starport.com/wiki/ini-editing/typed-inis/universe)).
- Each system file's `[Object]` sections give 3-D `pos`, plus ([Starport: system](https://the-starport.com/wiki/ini-editing/typed-inis/system)):
  - Dockable bases: `base` and `dock_with`. In 1.0, e.g. `Li01_11` has `base = Li01_11_Base`.
  - Faction: `reputation`. This is where a base's owning faction comes from.
  - Jump gates and holes: `goto = <system>, <target object>, <tunnel effect>`, e.g. `Li01_to_Li02 … goto = Li02, Li02_to_Li01, gate_tunnel_bretonia` in 1.0. Gate or hole is told apart by archetype (FLCompanion classifies archetypes when it loads solars, [Datas.cpp](https://github.com/dsyalex/FLCompanion/blob/master/Datas.cpp)).
  - Trade lanes: rings chained by `prev_ring` / `next_ring`.
- Zones can set `drag_modifier`, which divides speed inside them ([Starport: system](https://the-starport.com/wiki/ini-editing/typed-inis/system)). Nebulae and fields slow travel.
- Travel-time constants. These are **FLCompanion's defaults, not engine values read from files**: cruise 300 units/s, trade lane 2,000 units/s, jump gate and jump hole 15 s each, docking 20 s, lane entry 0 s (10 s in its settings dialog defaults) ([Datas.cpp](https://github.com/dsyalex/FLCompanion/blob/master/Datas.cpp), [SpeedDelaysDlg.cpp](https://github.com/dsyalex/FLCompanion/blob/master/SpeedDelaysDlg.cpp)). FLCompanion runs shortest paths over gates, holes and lanes, with options to avoid each. Librelancer also parses a `[SystemConnections]` "shortest path" INI ([ShortestPathIni.cs](https://codeberg.org/Librelancer/Librelancer/src/branch/main/src/LibreLancer.Data/Schema/Universe/ShortestPathIni.cs)), which may give precomputed system-to-system hops. Which vanilla file holds it is **unverified**.
- Librelancer's editor has a Trading Planner tab that ranks routes by hop count and straight-line distance, not lanes or time ([TradingPlannerTab.cs](https://codeberg.org/Librelancer/Librelancer/src/branch/main/src/Editor/LancerEdit/GameContent/TradingPlannerTab.cs)). That's the weaker model `AGENTS.md` warns about.

### 1.7 Names

Files hold nicknames and numeric IDs (`strid_name`, `ids_name`). Display names live in string tables inside resource DLLs listed in `freelancer.ini` `[Resources]`, with `resources.dll` hard-coded as DLL 0 ([flint paths.py](https://github.com/biqqles/flint/blob/master/flint/paths.py); [flint dll.py](https://github.com/biqqles/flint/blob/master/flint/formats/dll.py)). Getting names like "Planet Manhattan" means parsing PE resources. Until then, nicknames are usable.

## 2. Existing parsers and libraries

Repository metadata (language, licence, last push) is from the GitHub API on 2026-12-21, unless noted otherwise.

| Project | Lang | Parses | Licence | Maintained? | Notes |
|---|---|---|---|---|---|
| [biqqles/flint](https://github.com/biqqles/flint) (`pip install fl-flint`) | Python ≥3.6 | BINI, text INI, resource DLL, UTF; goods, markets (`Base.sells()/buys()`), systems, gates (`System.connections()`), lanes (`System.lanes()`), factions | MPL-2.0 | Last push 2023-04; "API is unstable until v1.0" ([wiki](https://github.com/biqqles/flint/wiki)) | Cleanest reference for the market logic ([routines.py `get_markets`](https://github.com/biqqles/flint/blob/master/flint/routines.py)) |
| [Librelancer](https://codeberg.org/Librelancer/Librelancer) (moved from GitHub to Codeberg in Oct 2026, [announcement](https://librelancer.net/2026/10/10/moving-to-codeberg.html)) | C# | Full engine reimplementation: BINI ([BinaryIniParser.cs](https://codeberg.org/Librelancer/Librelancer/src/branch/main/src/LibreLancer.Data/Ini/BinaryIniParser.cs)), all typed INIs, DLLs; LancerEdit Trading Planner | MIT ([LICENSE](https://codeberg.org/Librelancer/Librelancer/src/branch/main/LICENSE)) | Very active (commit 2026-12-21) | Its [AGENTS.md](https://codeberg.org/Librelancer/Librelancer/src/branch/main/AGENTS.md) allows AI use for understanding and research and forbids AI-generated contributions |
| [dsyalex/FLCompanion](https://github.com/dsyalex/FLCompanion) (Freelancer Companion, by Olivier "Wizou" Marcoux; [SourceForge](https://sourceforge.net/projects/flcompanion), [original site](http://wiz0u.free.fr/prog/flc)) | C++/MFC (Windows) | goods, markets, universe, systems, lanes, gates and holes, mining; trade-route calculator with path and time; "can load prices from running game" | CC BY-NC-SA 4.0 for the open-source release ([LICENSE.txt](https://github.com/dsyalex/FLCompanion/blob/master/LICENSE.txt)) | Fork last pushed 2023-10, Discovery-focused | Closest existing tool to this project ([ReadMe](https://github.com/dsyalex/FLCompanion/blob/master/ReadMe.txt)). Non-commercial, share-alike: don't copy code |
| [darklab8/fl-darkstat](https://github.com/darklab8/fl-darkstat) | Go | Whole data set; static site + JSON REST API (Swagger); trade, ore and travel routes; Discovery PoBs | AGPL-3.0 plus extra terms (below) | Very active (push 2026-12-21) | Successor to Dan Tascau's FLStat ([README](https://github.com/darklab8/fl-darkstat/blob/master/README.md)) |
| [skeeto/binitools](https://github.com/skeeto/binitools) | C | BINI ↔ text (`unbini`, `bini`) | Unlicense | Last push 2021 | Useful CLI to make text copies for inspection |
| [Polarts/bini-lib](https://github.com/Polarts/bini-lib) | TypeScript | BINI | MIT | Last push 2023-11, 0 stars | Possible TS dependency. I didn't review the code |
| [Lizerium/Lizerium.BINI.Converter](https://github.com/Lizerium/Lizerium.BINI.Converter) ([web app](https://lizerium.github.io/Lizerium.BINI.Converter/)) | C#, JS | BINI ↔ text, in the browser, "without uploading files anywhere" | MIT | Active (2026-12) | Same author: [LizeriumDataToolkit](https://github.com/Lizerium/LizeriumDataToolkit) (C#, built on Librelancer data, licence not asserted) |
| [TobiasWeiseX/Bini](https://github.com/TobiasWeiseX/Bini) | Python | BINI read/write | not asserted on GitHub | Last push 2019 | |
| [DomGries/FreelancerModStudio](https://github.com/DomGries/FreelancerModStudio) / [Lazrius/FLModStudio](https://github.com/Lazrius/FLModStudio) | C# | INI editor with 3D system editor | GPL-3.0 | 2020; Lazrius fork archived | Editor, not a data API |
| [TheStarport/FLHook](https://github.com/TheStarport/FLHook) | C++ | Server plugin framework | GPL-3.0 | Archived 2026-07 | Server-side hooks for mods. Not needed for static data |
| [BC46/FLSharp](https://github.com/BC46/FLSharp), [HaydnTrigg/Liberty](https://github.com/HaydnTrigg/Liberty) | C++ | Engine fixes / reverse engineering | MIT / GPL-3.0 | Active | Not data parsers |
| PyFL ([Starport post](https://the-starport.com/forums/post/5727)) | Python | "reads and parses ALL Freelancer ini files" | not stated | The linked repo `FWolfe/PyFL` returns 404 | Dead |

**darkstat licence warning.** On top of AGPL-3.0, its [LICENSE](https://github.com/darklab8/fl-darkstat/blob/master/LICENSE) and README say the code may not be used for training neural networks, nor "processed by already trained neural network unless permitted by original author". This repo is worked on by AI agents, so treat darkstat's **source** as off-limits. Comparing our output with its **published pages** by hand is fine. I stopped reading its source once I saw this.

## 3. Community datasets and websites

| Source | Covers | Download? | Trust | Link |
|---|---|---|---|---|
| darkstat, vanilla build | Bases, commodities (best buy/sell per base), one-way and two-way deals, "Trade from/to", travel routes; route rows show transport time in seconds and profit per volume per second. Footer: "v1.155.0 refreshed at 2026-12-21" | Static HTML (scrape only). The JSON API runs only on server deployments. `darkstat-vanilla.dd84ai.com` did not resolve on 2026-12-21. The Discovery API lives at [darkstat.dd84ai.com/swagger](https://darkstat.dd84ai.com/swagger/index.html) | High. Generated from game files; prices I spot-checked match the 1.0 data. Its time model is undocumented | [site](https://darklab8.github.io/fl-data-vanilla/), [trade deals](https://darklab8.github.io/fl-data-vanilla/st/trade_deals.html), [docs](https://darklab8.github.io/fl-data-vanilla/docs.html), [deploy repo](https://github.com/darklab8/fl-data-vanilla) (AGPL-3.0) |
| Makeshift/freelancer_binis | Every 1.0 and beta DATA INI converted to text, plus `NICKNAME_HASHES.txt` | Yes (git) | Faithful copy of the disc files | [repo](https://github.com/Makeshift/freelancer_binis). No licence; it redistributes Microsoft's files (see §5) |
| The Starport wiki and forums | File-format docs (typed INIs, binaries) | Read-only | Best format docs, but many pages are marked "work in progress" | [INI editing](https://the-starport.com/wiki/ini-editing) |
| Freelancer fandom wiki | Commodity and trade-route pages reportedly exist | Scrape only | **Unverified**: returned HTTP 402 to my fetcher | [Trade Routes](https://freelancer.fandom.com/wiki/Trade_Routes) |
| GameFAQs "Trade Route Guide" (FedUpWithRegist) | Hand-written vanilla routes | Text | **Unverified**: HTTP 403 | [faq 80060](https://gamefaqs.gamespot.com/pc/913966-freelancer/faqs/80060) |
| Sybex strategy guide (2003) on archive.org | Has a "Commodity Prices" chapter per its table of contents (seen only via search snippet) | PDF | Print guide; copyrighted | [archive.org](https://archive.org/download/Freelancer_Guide/Freelancer_Guide_text.pdf) |
| The Lancers Reactor | 2003-era fan site for news, mods and utilities ([MobyGames credit](https://www.mobygames.com/game/8565/freelancer/)) | Not found online | No price data found | — |

I found no maintained JSON/CSV dump of vanilla per-base prices on GitHub (searched GitHub repos and code for `MarketGood`, `freelancer bini`, and topic `freelancer-game`).

## 4. Mods

- **Discovery** (Discovery Gaming Community) uses its own data. darkstat's Discovery build is at [fl-data-discovery](https://darklab8.github.io/fl-data-discovery/), with a backend and API at [darkstat.dd84ai.com](https://darkstat.dd84ai.com/swagger/index.html). darkstat's trading search "accounts for Discovery player owned bases trading" ([README](https://github.com/darklab8/fl-darkstat/blob/master/README.md)). Player-owned bases have prices that don't come from INI files. Discovery's base price for Boron differs from vanilla (search snippet of [Discovery wiki: Boron](https://www.discoverygc.com/wiki2/Boron); page returned 403). The [Discovery wiki trade-route page](https://www.discoverygc.com/wiki/Common_Trade_Route) is reportedly "very out of date" (search snippet; 403). Whether Discovery's NPC-base prices move when you sell is **unverified**. A Discovery server operator wrote that "variable buy and sell prices … are not a feature Freelancer supports" ([forum, via search snippet](https://discoverygc.com/forums/showthread.php?tid=202116)).
- **Dynamic-economy mods do exist.** A ModDB feature describes one in which selling lowers a price that then recovers over time, driven by a server program that updates a client DLL ([ModDB](https://www.moddb.com/features/a-true-dynamic-economy); via search snippet, the page returned 403). FLCompanion lists "DynEconUpdater" as compatible and can read live prices from the running game's memory ([ReadMe](https://github.com/dsyalex/FLCompanion/blob/master/ReadMe.txt), [DynEconDlg.cpp](https://github.com/dsyalex/FLCompanion/blob/master/DynEconDlg.cpp)). A static extractor can't serve such mods.
- **`price_variance`** lets a mod randomise prices on each landing (§1.4).
- darkstat also publishes FLSR and Discovery 4.86 builds. Its README says Freelancer Universe, HD Edition and Open Sirius were tested at some point ([README](https://github.com/darklab8/fl-darkstat/blob/master/README.md)). The [Starport darkstat thread](https://the-starport.com/forums/post/65728) says "Currently supports Vanilla, Discovery and FLSR". Whether HD Edition changes the vanilla economy is **unverified**.

Takeaway: an extractor that reads `freelancer.ini` and the typed INIs covers most file-based mods for free. Player-owned bases and dynamic economies need live data and are out of scope for v1.

## 5. Legal and practical notes

Not legal advice.

- Microsoft acquired Digital Anvil "and with it the rights to Freelancer" in December 2000 ([Microsoft press release, 2003](https://news.microsoft.com/source/2003/03/04/the-ultimate-space-adventure-begins-as-pc-game-freelancer-hits-store-shelves/); seen via search snippet). Microsoft stopped supporting the game on 8 April 2008 ([Wikipedia](https://en.wikipedia.org/wiki/Freelancer_(video_game))). It isn't sold on Steam or GOG ([PC Gamer](https://www.pcgamer.com/18-classic-pc-games-you-still-cant-get-digitally/), [GOG dreamlist](https://www.gog.com/dreamlist/game/freelancer); via search snippets). The data files are Microsoft's copyrighted material, and so are names and infocard text from the DLLs.
- Others do redistribute it: [freelancer_binis](https://github.com/Makeshift/freelancer_binis) mirrors the whole DATA folder, and darkstat publishes derived tables. That doesn't make it safe for this repo.
- **Recommendation:** read the player's own install at run time, and don't commit extracted files or a generated `universe.json`. `AGENTS.md` already says `universe.json` stays out of version control. Write test fixtures by hand with invented nicknames and numbers, the way `app/public/data/sample.json` does. A handful of real numbers (individual prices and multipliers) in tests or docs is low-risk. Full tables are not.
- Licences of reference code: flint (MPL-2.0) and Librelancer (MIT) can be read and adapted with attribution. FLCompanion (CC BY-NC-SA 4.0) can be read for ideas; don't copy it. darkstat's source must not be fed to AI tools at all, per its licence.

## 6. Checked against a real install: Freelancer HD Edition v0.8

Checked by hand against the player's own install on 2026-12-21. Everything below was read from those files.

- **Plain text, not BINI.** `EXE/freelancer.ini`, `goods.ini`, `market_commodities.ini`, `shiparch.ini`, `select_equip.ini` and `universe.ini` all start with a readable `[Section]` line. Lines end in CRLF. The converter should still accept BINI for original-disc installs.
- **Find files through `EXE/freelancer.ini`.** Its `[Data]` section lists every file the game loads, with Windows backslash paths in lower case (`equipment\market_commodities.ini`). The folders on disk are upper case (`DATA/EQUIPMENT/`), so resolve paths case-insensitively. There are several `goods`, `markets` and `ships` entries; read them all.
- **Nicknames vary in case** between files (`Bw03_01_base` in markets, `Li01_01_Base` in universe.ini). Lower-case every nickname.
- **Prices are the same as vanilla 1.0.** All 1,994 `MarketGood` entries in `market_commodities.ini` and all 40 commodity base prices in `goods.ini` match the 1.0 disc data numerically. HD Edition only rewrote the number formatting (`4.250000` → `4.25`). The three darkstat figures from the summary come out exactly: 225 × 3.6667 = 825, 225 × 4.6667 = 1,050, 100 × 20 = 2,000.
- **No random prices.** None of the 183 base files under `DATA/UNIVERSE/SYSTEMS/*/BASES/` contains `price_variance`.
- **Volume:** commodity `[Commodity]` sections in `select_equip.ini` carry `volume = 1`.
- **Decay:** the three perishables have `decay_per_second = 1` with `hit_pts = 100` (Alien Organisms, Luxury Food) or `200` (MOX). FLCompanion reads this as one unit lost every `hit_pts / decay_per_second` seconds for the whole stack (its `Datas.cpp` and `FLCompanionDlg.cpp`, read for the idea only). Not verified in-game.
- **Ships:** each `[Ship]` section in `shiparch.ini` has `nickname`, `type` (FIGHTER, FREIGHTER, CRUISER…), `hold_size` and `ids_name`. Bases sell ship *packages*, not ships: `market_ships.ini` lists `marketgood = <x>_package, …` for 58 bases. A package links to a hull and the hull to the ship through `goods.ini`. Follow that chain and keep only ships some base sells; NPC-only ships include capital ships with absurd holds (1,000,000).
- **Map:** `universe.ini` has 198 `[Base]` sections (nickname, system, `strid_name`) and 53 `[system]` sections (nickname, file, `strid_name`). A system file such as `UNIVERSE/SYSTEMS/LI01/li01.ini` has `goto = <system>, <object>, <tunnel>` lines for jump gates and holes, `Trade_Lane_Ring` objects for lanes, and `pos` for every object. A base's planet or station object names it with `base = <nickname>` and its faction with `reputation`.
- **Names** are numeric ids (`strid_name`, `ids_name`) into the DLLs listed in `[Resources]` of `freelancer.ini`, with HD Edition's `HDEResources.dll` added. The `*_vanilla.dll` copies next to them aren't listed there, so the game doesn't load them.

## Sources

Primary (format docs, code, data):
- Bas Westerbaan, *Freelancer's Binary Initialization File Format ("BINI") Specification* (2004): http://blog.w-nz.com/uploads/bini.pdf
- The Starport wiki: [INI editing](https://the-starport.com/wiki/ini-editing), [markets](https://the-starport.com/wiki/ini-editing/typed-inis/markets), [goods](https://the-starport.com/wiki/ini-editing/typed-inis/goods), [equipment](https://the-starport.com/wiki/ini-editing/typed-inis/equipment), [universe](https://the-starport.com/wiki/ini-editing/typed-inis/universe), [system](https://the-starport.com/wiki/ini-editing/typed-inis/system), [freelancer.ini](https://the-starport.com/wiki/ini-editing/hardcoded-inis/exe/freelancer.ini)
- The Starport forums: [BINI format thread](https://the-starport.com/forums/topic/406/bini-format/11), [StarTrader on markets (post 5072)](https://the-starport.com/forums/post/5072), [price_variance (post 26167)](https://the-starport.com/forums/post/26167), [price randomiser (post 430)](https://the-starport.com/forums/post/430), [darkstat announcement (post 65728)](https://the-starport.com/forums/post/65728), [PyFL (post 5727)](https://the-starport.com/forums/post/5727)
- KLGS repost of StarTrader: https://klgs.forumactif.org/t115-commodities-and-bases
- flint: https://github.com/biqqles/flint ([routines.py](https://github.com/biqqles/flint/blob/master/flint/routines.py), [goods.py](https://github.com/biqqles/flint/blob/master/flint/entities/goods.py), [bini.py](https://github.com/biqqles/flint/blob/master/flint/formats/bini.py), [paths.py](https://github.com/biqqles/flint/blob/master/flint/paths.py), [wiki](https://github.com/biqqles/flint/wiki))
- Librelancer: https://codeberg.org/Librelancer/Librelancer ([move announcement](https://librelancer.net/2026/10/10/moving-to-codeberg.html))
- FLCompanion: https://github.com/dsyalex/FLCompanion, https://sourceforge.net/projects/flcompanion, http://wiz0u.free.fr/prog/flc
- darkstat: https://github.com/darklab8/fl-darkstat (README and LICENSE only), https://darklab8.github.io/fl-data-vanilla/, https://darklab8.github.io/fl-data-discovery/
- BINI tools: https://github.com/skeeto/binitools, https://github.com/Polarts/bini-lib, https://github.com/Lizerium/Lizerium.BINI.Converter, https://github.com/TobiasWeiseX/Bini
- Converted 1.0 data: https://github.com/Makeshift/freelancer_binis

Secondary or not fetched directly (search snippets, blocked pages):
- Wikipedia, *Freelancer (video game)*: https://en.wikipedia.org/wiki/Freelancer_(video_game)
- ModDB, "A true dynamic economy": https://www.moddb.com/features/a-true-dynamic-economy
- Discovery wiki: https://www.discoverygc.com/wiki2/Boron, https://www.discoverygc.com/wiki/Common_Trade_Route; forum: https://discoverygc.com/forums/showthread.php?tid=202116
- Freelancer fandom: https://freelancer.fandom.com/wiki/Trade_Routes
- GameFAQs trade route guide: https://gamefaqs.gamespot.com/pc/913966-freelancer/faqs/80060
- Sybex guide: https://archive.org/download/Freelancer_Guide/Freelancer_Guide_text.pdf
- Microsoft press release (2003): https://news.microsoft.com/source/2003/03/04/the-ultimate-space-adventure-begins-as-pc-game-freelancer-hits-store-shelves/
- PC Gamer: https://www.pcgamer.com/18-classic-pc-games-you-still-cant-get-digitally/
