# Freelancer Trader

Helps a Freelancer player decide what to buy, where to sell it and which way to fly. The game's own terms (system, base, commodity, route, connections) are defined in [AGENTS.md](AGENTS.md#domain); this glossary covers the terms for working with a running game.

## Language

**Bridge**:
The companion program that runs on the game computer and links the running game to the app.
_Avoid_: Reader, hook, server, API

**Live value**:
A fact about the player that comes from the game and not from the player's typing.
_Avoid_: Auto value, synced value

**Pinned value**:
A value the player typed to replace a live one, kept until they go back to live.
_Avoid_: Override, manual value

**Stale value**:
The last known live value, once the game can no longer confirm it.
_Avoid_: Old value, cached value

**Current base**:
The base the player last docked at, including while they are flying.
_Avoid_: Location, position, nearest base

**Loan**:
Credits lent to the player to cover what they are short for one chosen trade. Only one can be open at a time.
_Avoid_: Advance, debt, credit (in the game, credits are money)

**Interest**:
A fixed share of the amount borrowed, owed on top of it however long the trip takes.
_Avoid_: Fee, rate per minute

**Financed goods**:
The cargo bought with the help of a loan. Its sale repays the loan first, at whatever base it is sold.
_Avoid_: Collateral, loan cargo
