import { credits, goodLabels, iconHtml, minutes, timeSplit } from "./format";
import { findGoTo, type GoToOption } from "./go-to";
import { escapeHtml } from "./html";
import { legMaps } from "./leg-maps";
import * as logbook from "./logbook";
import type { FlownRoute, Logbook } from "./logbook";
import { loopSearch } from "./loop-search";
import { nextLap, type LoopGroup } from "./loops";
import { cardHtml, drawingSize, FULL_SCREEN, revealCutGoals, type MapCard } from "./map-cards";
import { numberField } from "./number-field";
import { picker, type PickerGroup } from "./picker";
import { placeIcon } from "./place-icons";
import { figures, routeKey, stopsOf, type Route } from "./route";
import { routeCard, type Names } from "./route-card";
import type { PlanMode, Settings } from "./state";
import type { SystemMapData } from "./system-map";
import { findTrades, tradeRoute, type PlayerQuery, type Trade } from "./trades";
import { buildGraph } from "./travel";
import type { Base, Universe } from "./types";
import { NAV_ICONS } from "./ui-icons";

const MAX_ROWS = 40;

/** What the list on the right was last filled with. */
type Plans =
  | { mode: "trades"; trades: Trade[] }
  | { mode: "loops"; groups: LoopGroup[] }
  | { mode: "go-to"; out: GoToOption[]; back: GoToOption[] };

/**
 * The main page: the route being flown, the best plan of the chosen kind with its legs, the list
 * of other plans, and the maps of whichever leg is picked.
 */
export function plannerPage(options: {
  universe: Universe;
  settings: Settings;
  names: Names;
  mapBySystem: Map<string, SystemMapData>;
  baseGroups: PickerGroup[];
  accessible: () => ReadonlySet<string>;
  save: () => void;
  log: () => Logbook;
  setLog: (log: Logbook) => void;
  onFullScreen: (maps: MapCard[]) => void;
  creditsAreLive: () => boolean;
}): { update: () => void; showFlight: () => void; land: (base: string) => void } {
  const { universe, settings, names, mapBySystem, save, log, setLog } = options;
  const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
  const graph = universe.map ? buildGraph(universe.map.objects) : undefined;

  let plans: Plans = { mode: "trades", trades: [] };
  let searching = false;
  let searchFailed = false;
  /** The plan picked in the list, by key; the best one when it isn't there (any more). */
  let picked: string | undefined;
  /** Go to: how many stops to add there and back; the best-paying when not picked. */
  let pickedStops: { out?: number; back?: number } = {};
  /** Loops whose similar ones are unfolded. */
  const unfolded = new Set<string>();
  /** The leg whose maps are showing: of the plan, or of the route being flown. */
  let shown: { card: "plan" | "flight"; leg: number } = { card: "plan", leg: 0 };
  let shownMaps: MapCard[] = [];
  /** The leg ticked off because the player landed, until they do something else with the route. */
  let landed: { flight: string; leg: number } | undefined;

  const query = (): PlayerQuery => ({
    here: settings.here,
    accessible: options.accessible(),
    hold: settings.hold,
    credits: settings.credits,
    avoid: new Set(settings.avoid),
    travel: settings.travel,
    hassle: settings.hassle,
  });

  const searchLoops = loopSearch(
    universe,
    (groups) => {
      if (settings.mode !== "loops") return;
      searching = searchFailed = false;
      plans = { mode: "loops", groups };
      render();
    },
    () => {
      if (settings.mode !== "loops") return;
      searching = false;
      searchFailed = true;
      plans = { mode: "loops", groups: [] };
      render();
    },
  );

  /** Works the plans out again after a change to anything they depend on. */
  function update() {
    const q = query();
    searching = settings.mode === "loops";
    if (settings.mode === "loops") {
      if (plans.mode !== "loops") plans = { mode: "loops", groups: [] };
      searchLoops({ ...q, maxStops: settings.maxStops, throughHere: settings.throughHere });
    } else if (settings.mode === "trades") {
      let trades = findTrades(universe, { ...q, rankBy: settings.rankBy });
      if (settings.buyHereOnly) trades = trades.filter((t) => t.buyAt.id === settings.here);
      plans = { mode: "trades", trades };
    } else {
      plans = { mode: "go-to", ...goTo(q) };
    }
    render();
  }

  function goTo({ here, ...q }: PlayerQuery): { out: GoToOption[]; back: GoToOption[] } {
    const to = settings.destination;
    if (!to) return { out: [], back: [] };
    const { maxDetour } = settings;
    const out = findGoTo(universe, { ...q, from: here, to, maxDetour, part: "main" });
    // What the way there earns pays for the first load back.
    const earned = pickOption(out, pickedStops.out)?.profit ?? 0;
    const back = settings.andBack ? findGoTo(universe, { ...q, credits: q.credits + earned, from: to, to: here, maxDetour, part: "back" }) : [];
    return { out, back };
  }

  /** The picked number of stops when there is such a way, else the one that pays most: the last. */
  const pickOption = (ways: GoToOption[], added: number | undefined) => ways.find((o) => o.added === added) ?? ways.at(-1);

  /** The plan on the card, and whether it's the best one. */
  function shownPlan(): { route: Route; isBest: boolean } | undefined {
    if (plans.mode === "trades") {
      const trade = plans.trades.find((t) => routeKey(tradeRoute(t)) === picked) ?? plans.trades[0];
      return trade && { route: tradeRoute(trade), isBest: trade === plans.trades[0] };
    }
    if (plans.mode === "loops") {
      const best = plans.groups[0]?.best;
      const route = plans.groups.flatMap((g) => [g.best, ...g.similar]).find((r) => routeKey(r) === picked) ?? best;
      return route && { route, isBest: route === best };
    }
    const out = pickOption(plans.out, pickedStops.out);
    if (!out) return undefined;
    const back = pickOption(plans.back, pickedStops.back);
    return { route: { kind: "go-to", legs: [...out.legs, ...(back?.legs ?? [])] }, isBest: true };
  }

  // Rendering

  function render() {
    const { mode } = settings;
    document.querySelectorAll<HTMLElement>("[data-mode]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.mode === mode)));
    document.querySelectorAll<HTMLElement>("[data-for-mode]").forEach((el) => (el.hidden = el.dataset.forMode !== mode));

    const flight = logbook.currentFlight(log());
    const plan = shownPlan();
    if (shown.card === "flight" && !flight) shown = { card: "plan", leg: 0 };
    const route = shown.card === "flight" ? flight!.route : plan?.route;
    if (route) shown.leg = Math.min(shown.leg, route.legs.length - 1);

    $("flight").innerHTML = flight ? flightCard(flight) : "";
    $("best").innerHTML = plan ? planCard(plan.route, plan.isBest, flight) : `<div class="empty">${nothingFound()}</div>`;
    $("routes").innerHTML = plan ? list(plan.route) : "";
    $("trades-page").classList.toggle("plans-searching", searching);
    renderMaps(route);
  }

  function nothingFound(): string {
    if (searching) return "Searching loops…";
    if (searchFailed) return "The loop search stopped with an error. Reload the page to try again.";
    const open = '<a href="#bases">Open more bases</a>, or raise your credits or hold.';
    if (settings.mode === "trades") return `No profitable trade with these bases. ${open}`;
    if (settings.mode === "loops") return `No profitable loop with these bases. ${open}`;
    if (!settings.destination) return "Pick where you need to go.";
    if (settings.destination === settings.here) return "You're docked there already. Pick another destination.";
    return "There's no way to fly there from where you're docked.";
  }

  function planCard(route: Route, isBest: boolean, flight: FlownRoute | undefined): string {
    // A loop on its second lap has lost its approach, and may carry other goods.
    const way = (r: Route) => stopsOf(r.legs.filter((l) => r.kind !== "loop" || l.part === "main")).join(">");
    const flying = flight && !flight.finishedAt && flight.route.kind === route.kind &&
      (route.kind === "loop" ? way(flight.route) === way(route) : routeKey(flight.route) === routeKey(route));
    return routeCard(route, names, {
      id: "plan",
      rankedBy: settings.mode === "loops" || (settings.mode === "trades" && settings.rankBy === "profitPerMinute") ? "profitPerMinute" : "profit",
      shownLeg: shown.card === "plan" ? shown.leg : undefined,
      heading: isBest ? "" : `<p class="picked">A plan you picked in the list <button type="button" class="link" data-best>Back to the best</button></p>`,
      actions: flying ? '<span class="hint">You\'re flying this.</span>' : '<button type="button" class="main-button" data-fly>Fly this</button>',
    });
  }

  function flightCard(e: FlownRoute): string {
    const loop = e.route.kind === "loop";
    const allDone = e.done === e.route.legs.length;
    const title = e.finishedAt ? "Route done" : loop ? `Flying now · lap ${e.laps + 1}` : "Flying now";
    const actions = e.finishedAt
      ? '<button type="button" class="plain-button" data-flight="close">Close</button>'
      : `${loop && allDone ? '<button type="button" class="main-button" data-flight="again" title="Loads for the credits and hold in the top bar">Fly another lap</button>' : ""}
         <button type="button" class="plain-button" data-flight="finish">Finish</button>
         <button type="button" class="plain-button" data-flight="close" title="Keep it in the history for later">Set aside</button>
         ${loop && allDone && !options.creditsAreLive() ? '<span class="hint">Update your credits first: the next lap is loaded for them.</span>' : ""}`;
    const justLanded = landed?.flight === e.id && landed.leg === e.done - 1 ? e.route.legs[landed.leg] : undefined;
    const notice = justLanded
      ? `<p class="landed-notice" role="status">Landed at ${escapeHtml(names.bases.get(justLanded.to)!.name)}: leg ${e.done} ticked off. <button type="button" class="link" data-flight="undo-landing">Undo</button></p>`
      : "";
    return routeCard(e.route, names, {
      id: "flight",
      rankedBy: loop ? "profitPerMinute" : "profit",
      shownLeg: shown.card === "flight" ? shown.leg : undefined,
      done: e.done,
      heading: `<h3 class="flight-title"><span class="nav-icon">${NAV_ICONS.ship}</span>${title}</h3>${notice}`,
      actions,
    });
  }

  function renderMaps(route: Route | undefined) {
    const column = $("trip-maps");
    const scroller = $("trip-scroll");
    const leg = route?.legs[shown.leg];
    column.hidden = !graph || !leg;
    if (!graph || !leg) return;
    shownMaps = legMaps(leg, { graph, mapBySystem, bases: names.bases, systemName: names.systemName, here: settings.here });
    scroller.innerHTML = shownMaps.map((m) => cardHtml(m, drawingSize(scroller.clientWidth), FULL_SCREEN)).join("");
    // Another leg starts at its first map.
    const trip = `${leg.from}>${leg.to}`;
    if (column.dataset.trip !== trip) scroller.scrollTop = 0;
    column.dataset.trip = trip;
  }

  // The list of plans

  function list(current: Route): string {
    if (plans.mode === "trades") return tradeTable(plans.trades, routeKey(current));
    if (plans.mode === "loops") return loopTable(plans.groups, routeKey(current));
    const { out, back } = plans;
    return (
      waysTable("there", `To ${names.bases.get(settings.destination)!.name}`, out, pickOption(out, pickedStops.out)) +
      (settings.andBack ? waysTable("back", `Back to ${names.bases.get(settings.here)!.name}`, back, pickOption(back, pickedStops.back)) : "")
    );
  }

  const systemOf = (b: Base) => escapeHtml(names.systemName(b.system));
  /** A base with its system underneath, and the price when the table is too narrow for its own column. */
  const place = (b: Base, price: number) =>
    `<span class="place-cell">${placeIcon(b)}<span class="place">${escapeHtml(b.name)}<small>${systemOf(b)}<span class="narrow-only price"><i> · </i>${price.toLocaleString()} cr</span></small></span></span>`;

  function tradeTable(trades: Trade[], current: string): string {
    // The figure the trades are ranked by comes first; the other one sits after Units.
    const byMinute = settings.rankBy === "profitPerMinute";
    const profitCell = (t: Trade, cls: string) => `<td class="num ${cls}">${credits(t.profit)}</td>`;
    const perMinuteCell = (t: Trade, cls: string) => `<td class="num ${cls}">${credits(t.profitPerMinute)}</td>`;
    const [rankedHead, otherHead] = byMinute ? ["Per min", "Profit"] : ["Profit", "Per min"];
    const row = (t: Trade) => {
      const key = routeKey(tradeRoute(t));
      const { units, unitsLost, buyPrice, sellPrice } = t.cargo;
      const hassle = t.legs.reduce((sum, l) => sum + l.hassle, 0);
      return `<tr data-route="${escapeHtml(key)}" class="${key === current ? "selected" : ""}" title="Show this trade">
        ${byMinute ? perMinuteCell(t, "strong") : profitCell(t, "strong")}
        <td><span class="commodity">${iconHtml(t.commodity)}<span>${escapeHtml(t.commodity.name)}</span>${goodLabels(t.commodity)}</span></td>
        <td>${place(t.buyAt, buyPrice)}</td>
        <td class="num wide-col">${buyPrice.toLocaleString()}</td>
        <td>${place(t.sellAt, sellPrice)}</td>
        <td class="num wide-col">${sellPrice.toLocaleString()}</td>
        <td class="num wide-col">${units}${unitsLost ? `<small class="lost" title="Perishable: decays on the way">−${unitsLost} decay</small>` : ""}</td>
        ${byMinute ? profitCell(t, "wide-col") : perMinuteCell(t, "wide-col")}
        <td class="num" title="${timeSplit(t.minutes, hassle)}">${minutes(t.minutes)}</td>
      </tr>`;
    };
    return `<table>
      <thead><tr>
        <th class="num">${rankedHead}</th><th>Commodity</th><th>Buy at</th><th class="num wide-col">Buy</th><th>Sell at</th><th class="num wide-col">Sell</th>
        <th class="num wide-col">Units</th><th class="num wide-col">${otherHead}</th><th class="num">Time</th>
      </tr></thead>
      <tbody>${trades.slice(0, MAX_ROWS).map(row).join("")}</tbody>
    </table>
    ${trades.length > MAX_ROWS ? `<p class="hint">Showing the top ${MAX_ROWS} of ${trades.length} trades.</p>` : ""}`;
  }

  /** The goods a route carries, as icons in leg order. */
  const cargoIcons = (route: Route) =>
    route.legs
      .filter((l) => l.part !== "approach")
      .map((l) => {
        const good = l.cargo && names.commodities.get(l.cargo.commodity);
        return good
          ? `<span title="${escapeHtml(good.name)}">${iconHtml(good)}</span>`
          : '<span class="icon small empty-hold" title="Flown empty">–</span>';
      })
      .join("");

  function loopTable(groups: LoopGroup[], current: string): string {
    const row = (route: Route, group?: { key: string; similar: number }) => {
      const key = routeKey(route);
      const f = figures(route);
      const stops = stopsOf(route.legs.filter((l) => l.part === "main")).slice(0, -1).map((id) => names.bases.get(id)!);
      const open = group && unfolded.has(group.key);
      return `<tr data-route="${escapeHtml(key)}" class="${key === current ? "selected" : ""} ${group ? "" : "similar-loop"}" title="Show this loop">
        <td class="num strong">${credits(f.profitPerMinute)}</td>
        <td><span class="loop-stops">${stops.map((b) => `<span class="place">${escapeHtml(b.name)}<small>${systemOf(b)}</small></span>`).join('<span class="leg-arrow">→</span>')}</span>
          ${group?.similar ? `<button type="button" class="link similar-toggle" data-similar="${escapeHtml(group.key)}" aria-expanded="${open}">${open ? "Hide" : "Show"} ${group.similar} similar</button>` : ""}</td>
        <td class="wide-col"><span class="cargo-icons">${cargoIcons(route)}</span></td>
        <td class="num">${credits(f.profit)}<small class="phone-only">in ${minutes(f.minutes)}</small></td>
        <td class="num phone-hidden" title="${timeSplit(f.minutes, f.hassle)}">${minutes(f.minutes)}</td>
        <td class="num wide-col">${f.approach ? minutes(f.approach) : "–"}</td>
      </tr>`;
    };
    return `<table>
      <thead><tr><th class="num">Per min</th><th>Loop</th><th class="wide-col">Carries</th><th class="num">Profit</th><th class="num phone-hidden">Lap</th><th class="num wide-col">To get there</th></tr></thead>
      <tbody>${groups
        .map((g) => {
          const key = routeKey(g.best);
          return row(g.best, { key, similar: g.similar.length }) + (unfolded.has(key) ? g.similar.map((r) => row(r)).join("") : "");
        })
        .join("")}</tbody>
    </table>
    <p class="hint">Figures are for the first lap with your credits, each sale paying for the next load. Similar loops pass through the same systems.</p>`;
  }

  function waysTable(way: "there" | "back", title: string, ways: GoToOption[], current: GoToOption | undefined): string {
    if (!ways.length) return "";
    const direct = ways[0]!;
    const row = (o: GoToOption) => {
      const via = o.legs.slice(0, -1).map((l) => names.bases.get(l.to)!);
      return `<tr data-way="${way}" data-added="${o.added}" class="${o === current ? "selected" : ""}" title="Show this way">
        <td>${via.length ? `<span class="loop-stops"><span class="via">via</span>${via.map((b) => `<span class="place">${escapeHtml(b.name)}<small>${systemOf(b)}</small></span>`).join('<span class="leg-arrow">→</span>')}</span>` : "Direct"}</td>
        <td class="wide-col"><span class="cargo-icons">${cargoIcons({ kind: "go-to", legs: o.legs })}</span></td>
        <td class="num">${o.added ? `+${minutes(o.detour)}` : minutes(figures({ kind: "go-to", legs: o.legs }).minutes)}</td>
        <td class="num strong">${credits(o.profit)}${o.added ? `<small class="more">+${credits(o.profit - direct.profit)}</small>` : ""}</td>
      </tr>`;
    };
    const missing = [1, 2].filter((n) => !ways.some((o) => o.added === n)).map((n) => `${n} stop${n > 1 ? "s" : ""}`);
    return `<section class="ways"><h3>${escapeHtml(title)}</h3><table>
      <thead><tr><th>Way</th><th class="wide-col">Carries</th><th class="num">Time</th><th class="num">Profit</th></tr></thead>
      <tbody>${ways.map(row).join("")}</tbody>
    </table>
    ${missing.length ? `<p class="hint">Adding ${missing.join(" or ")} earns no more within ${settings.maxDetour} extra minutes.</p>` : ""}</section>`;
  }

  // Controls

  document.querySelectorAll<HTMLElement>("[data-mode]").forEach((button) =>
    button.addEventListener("click", () => {
      settings.mode = button.dataset.mode as PlanMode;
      picked = undefined;
      shown = { card: "plan", leg: 0 };
      save();
      update();
    }),
  );

  const changed = () => {
    save();
    update();
  };
  const checkbox = (id: string, key: "buyHereOnly" | "throughHere" | "andBack") => {
    const box = $<HTMLInputElement>(id);
    box.checked = settings[key];
    box.addEventListener("change", () => {
      settings[key] = box.checked;
      changed();
    });
  };
  const select = (id: string, value: string, set: (value: string) => void) => {
    const el = $<HTMLSelectElement>(id);
    el.value = value;
    el.addEventListener("change", () => {
      set(el.value);
      changed();
    });
  };
  select("rank-by", settings.rankBy, (v) => (settings.rankBy = v === "profitPerMinute" ? "profitPerMinute" : "profit"));
  select("max-stops", String(settings.maxStops), (v) => (settings.maxStops = v === "2" ? 2 : 3));
  checkbox("buy-here", "buyHereOnly");
  checkbox("through-here", "throughHere");
  checkbox("and-back", "andBack");
  const number = (id: string, value: number, set: (n: number) => void) =>
    numberField(id, value, (n) => {
      set(n);
      changed();
    });
  number("max-detour", settings.maxDetour, (n) => (settings.maxDetour = n));
  number("hassle-jump", settings.hassle.secondsPerJump, (n) => (settings.hassle.secondsPerJump = n));
  number("hassle-stop", settings.hassle.secondsPerStop, (n) => (settings.hassle.secondsPerStop = n));
  picker($("destination"), {
    icon: NAV_ICONS.flag,
    label: "Destination",
    placeholder: "Search a base or system",
    groups: [{ title: "", options: [{ value: "", name: "Pick a destination" }] }, ...options.baseGroups],
    value: settings.destination,
    onPick: (id) => {
      settings.destination = id;
      pickedStops = {};
      shown = { card: "plan", leg: 0 };
      changed();
    },
  });

  // Picking plans and legs

  /** In one column, what was asked for may be off the screen; side by side it's in view. */
  const bringIntoView = (id: string) => {
    if (matchMedia("(max-width: 900px)").matches) $(id).scrollIntoView({ behavior: "smooth" });
  };

  $("routes").addEventListener("click", (e) => {
    const target = e.target as HTMLElement;
    const toggle = target.closest<HTMLElement>("[data-similar]");
    if (toggle) {
      const key = toggle.dataset.similar!;
      unfolded.has(key) ? unfolded.delete(key) : unfolded.add(key);
      render();
      return;
    }
    const row = target.closest<HTMLElement>("tr[data-route], tr[data-way]");
    if (!row) return;
    shown = { card: "plan", leg: 0 };
    if (row.dataset.way) {
      const added = Number(row.dataset.added);
      if (row.dataset.way === "back") {
        pickedStops.back = added;
        // Show the way that was picked, not the way there.
        shown.leg = plans.mode === "go-to" ? pickOption(plans.out, pickedStops.out)!.legs.length : 0;
      } else {
        pickedStops.out = added;
      }
      update();
    } else {
      picked = row.dataset.route;
      render();
    }
    bringIntoView("best");
  });

  const showLeg = (e: Event, card: "plan" | "flight") => {
    const leg = (e.target as HTMLElement).closest<HTMLElement>("[data-leg]");
    if (!leg) return;
    shown = { card, leg: Number(leg.dataset.leg) };
    render();
    // The card was redrawn: put the keyboard back where it was.
    $(card === "plan" ? "best" : "flight").querySelector<HTMLElement>(`[data-leg="${shown.leg}"]`)?.focus({ preventScroll: true });
    if (graph) bringIntoView("trip-maps");
  };

  $("best").addEventListener("click", (e) => {
    const target = e.target as HTMLElement;
    if (target.closest("[data-best]")) {
      picked = undefined;
      shown = { card: "plan", leg: 0 };
      render();
    } else if (target.closest("[data-fly]")) {
      const plan = shownPlan();
      if (!plan) return;
      setLog(logbook.startFlight(log(), plan.route, Date.now()));
      showFlight();
    } else {
      showLeg(e, "plan");
    }
  });

  $("flight").addEventListener("click", (e) => {
    const flight = logbook.currentFlight(log());
    const action = (e.target as HTMLElement).closest<HTMLElement>("[data-flight]")?.dataset.flight;
    if (!flight) return;
    if (action === "undo-landing" && landed) {
      setLog(logbook.setDone(log(), flight.id, landed.leg, Date.now()));
      shown = { card: "flight", leg: landed.leg };
    }
    if (action) landed = undefined;
    if (action === "finish") setLog(logbook.finishFlight(log(), flight.id, Date.now()));
    if (action === "close") setLog(logbook.setAside(log()));
    if (action === "again") {
      setLog(logbook.flyAgain(log(), flight.id, nextLap(universe, flight.route, query())));
      shown = { card: "flight", leg: 0 };
    }
    action ? render() : showLeg(e, "flight");
  });
  $("flight").addEventListener("change", (e) => {
    const box = e.target as HTMLInputElement;
    const flight = logbook.currentFlight(log());
    if (!flight || box.dataset.legDone === undefined) return;
    landed = undefined;
    const leg = Number(box.dataset.legDone);
    const done = box.checked ? leg + 1 : leg;
    setLog(logbook.setDone(log(), flight.id, done, Date.now()));
    // On to the next leg's maps.
    shown = { card: "flight", leg: Math.min(done, flight.route.legs.length - 1) };
    render();
    $("flight").querySelector<HTMLElement>(`[data-leg-done="${shown.leg}"]`)?.focus({ preventScroll: true });
  });

  /** The player landed at a base: ticks off the leg that ends there. */
  function land(base: string) {
    const next = logbook.landAt(log(), base, Date.now());
    if (next === log()) return;
    setLog(next);
    const flight = logbook.currentFlight(next)!;
    landed = { flight: flight.id, leg: flight.done - 1 };
    if (shown.card === "flight") shown.leg = Math.min(flight.done, flight.route.legs.length - 1);
    render();
  }

  function showFlight() {
    const flight = logbook.currentFlight(log());
    shown = { card: "flight", leg: flight ? Math.min(flight.done, flight.route.legs.length - 1) : 0 };
    render();
    $("flight").scrollIntoView({ block: "nearest" });
  }

  revealCutGoals($("trip-scroll"));
  // Any map of the leg opens them all.
  $("trip-scroll").addEventListener("click", (e) => {
    if ((e.target as HTMLElement).closest("[data-full-screen]")) options.onFullScreen(shownMaps);
  });

  // After a reload, a route being flown comes back on its next leg.
  const flight = logbook.currentFlight(log());
  if (flight) shown = { card: "flight", leg: Math.min(flight.done, flight.route.legs.length - 1) };

  return { update, showFlight, land };
}
