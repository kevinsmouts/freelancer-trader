# Freelancer Trader

Helps a Freelancer player decide what to buy, where to sell it and which way to fly. The game's own terms (system, base, commodity, route, connections) are defined in [AGENTS.md](AGENTS.md#domain); this glossary covers the terms for planning routes and for working with a running game.

## Language

### Planning

**Trade**:
One commodity bought at one base and sold at another.
_Avoid_: Route (for a single buy and sale), deal

**Stop**:
A base where the player docks as part of a route.
_Avoid_: Step, waypoint

**Leg**:
The flight from one stop to the next, either carrying one commodity or empty.
_Avoid_: Hop, step

**Route**:
One or more legs flown in order.
_Avoid_: Chain, path (a path is the way flown within a leg)

**Loop**:
A route that ends at the stop where it began, so it can be repeated. It has two or three different stops.
_Avoid_: Circuit, round trip

**Lap**:
One time around a loop.

**Approach**:
The flight from the current base to the first stop of a loop. It is flown once and is not part of the loop.

**Destination**:
A base the player needs to reach for their own reasons, such as a mission.
_Avoid_: Target, goal

**Detour**:
The extra minutes a route to a destination takes compared with flying there directly, hassle included.

**Hassle**:
Time added to every jump and every docking for the chores a flight model leaves out. It makes busy routes rank lower.
_Avoid_: Annoyance, penalty, overhead

**Contraband**:
A commodity that at least one lawful faction scans ships for.
_Avoid_: Illegal goods

**Flown route**:
A route the player chose to fly, kept as it was when chosen, with the legs done so far.
_Avoid_: Active route, saved route

### Running game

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
Credits lent to the player to cover what they are short for the cargo of one leg. Only one can be open at a time.
_Avoid_: Advance, debt, credit (in the game, credits are money)

**Interest**:
A fixed share of the amount borrowed, owed on top of it however long the trip takes.
_Avoid_: Fee, rate per minute

**Financed goods**:
The cargo bought with the help of a loan. Its sale repays the loan first, at whatever base it is sold.
_Avoid_: Collateral, loan cargo
