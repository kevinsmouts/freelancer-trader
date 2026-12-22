# Freelancer Trader

Tools for finding profitable trade routes in **Freelancer** (Digital Anvil / Microsoft, 2003), a space game where the player buys commodities at one base and sells them at another.

The core question every tool here answers: **given where I am and what I can reach, what should I buy, where should I sell it, and which way should I fly?**

## Status

**v0.1.0, unpackaged.** A web app ranks trades, loops and ways to a destination from real game data that a script extracts from the player's own install. A bridge reads the player's credits and current base from the running game (new, not yet tried on the game computer). The app runs from source with `pnpm dev`, or through the bridge. Packaging it as a v1 is still to be discussed.

## Documentation

- `CONTEXT.md`: the project's vocabulary (trade, leg, route, loop, hassle...). Use these words in code and interface.
- `docs/architecture.md`: how the extractor, the data format, flight times, ranking and the app work, the reasons behind each decision, known limits, and what packaging must solve. Read it before changing any of them. Update it with the change, and record new decisions and their reasons there.
- `docs/research/commodity-price-data.md`: the game's file formats, how prices and travel times are computed, and the licences of other tools. Read it before touching extraction rules or looking at another project's code.

## Commands

Run in `app/`, with pnpm, not npm:

- `pnpm dev` starts the app (also the `app` entry in `.claude/launch.json`).
- `pnpm test` and `pnpm build` (which also checks types) must pass before a change is done. Check interface changes in the browser too, at desktop and phone width: no test covers them.
- `start-bridge.cmd`, in the root, is what the player double-clicks on the Windows PC: it builds the app and starts the bridge (`pnpm bridge`), which serves both on port 4710.
- `pnpm bridge:simulate` runs the bridge anywhere with a made-up game, steered by typing `dock li01_01_base`, `credits 500`, `loaded false` or `running false`. Build first. `BRIDGE=http://<address>:4710 pnpm dev` links the development app to a bridge.
- `pnpm extract "/path/to/Freelancer"` rebuilds the game data. Needed after changing the extractor, or when a mod changes the game.

## Rules

- **Extracted game data may be in the repo**: `universe.json` and `icons/` under `app/public/data/`, by the owner's decision of 22 December 2026. Never commit the game's own files or the player's saves (`tools/windows-test/results/`). Test fixtures and `sample.json` are invented; keep them so.
- **Stay out of darkstat's source code**: its licence bars processing by AI. Its published pages are fine to check numbers against. FLCompanion is for ideas only, not for copying. Librelancer (MIT) may be adapted.
- **`Universe` in `app/src/types.ts` is the only link between extractor and app.** Anything new the app needs from the game goes through it.
- **`LiveState` in `app/src/live-state.ts` is the only link between bridge and app.** Only `bridge/windows.ts` may need Windows, and nothing may write to the game until loans are built.
- **Lower-case every game id**: the files mix case and the game ignores it.
- **Give CSS classes specific names.** `style.css` is one global sheet, and generic names such as `badge` and `empty` have collided before.

## Domain

- **System**: a star system (e.g. New York, California). The map is a graph of systems.
- **Base**: anywhere you can dock and trade: a planet, station or outpost. Each base sits in one system and belongs to one faction.
- **Commodity**: a tradeable good (e.g. Gold, Engine Components, Cardamine). A base sells some commodities and buys others, each at its own price.
- **Trade**: buy at base A, fly to base B, sell there. A **route** is one or more legs, where each sale pays for the next load; a **loop** is a route that ends where it began.
- **Connections**: **trade lanes** link points inside a system and are much faster than cruising through open space. **Jump gates** and **jump holes** connect systems. Travel time depends on which of these a path uses, so straight-line distance is a poor proxy.
- **Constraints on the player**:
  - **Cargo hold**: how many units the ship carries. This caps the profit of a single trip.
  - **Credits**: what you can afford to buy.
  - **Reputation**: a faction hostile to you won't let you dock at its bases, and hostile ships make some paths unsafe.
  - **Map access**: systems you haven't discovered or can't reach are out of the picture.

## What "best" means

Rank single trades by **profit per trip** by default: the player's choice. It is `sell price × units that survive the flight − buy price × units bought`, where units bought is the smaller of what fits in the hold and what the player can afford. Ties go to the shorter trip. **Profit per minute** is the second ranking, and the softer figure, since flight times are modelled from the map and not measured in the game.

Rank **loops by profit per minute**, because they are repeated. Rank **ways to a destination by total profit** within the player's limit on extra minutes. Every time includes **hassle**, extra seconds per jump and per stop.

Ranking per trip ignores distance, so with everything ticked the top route can start on the far side of the map. The player's ticked systems are what keep it within reach.

Every recommendation takes the player's **context** as input: current base, cargo hold, credits, and which factions and systems are open. A route the player can't dock at, can't afford or can't reach is not an answer.

Treat the unmodded game as the target: its prices are **static**, so a route that pays once pays every time. Mods (e.g. Discovery) change prices, add systems and may make the economy dynamic, so keep mod data swappable.
