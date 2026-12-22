import "./style.css";
import { findRoutes, type Route } from "./routes";
import { placeIcon } from "./place-icons";
import { bySystemRuns, indexMap, systemMapSvg, type Leg, type Pin } from "./system-map";
import { buildGraph, shortestPath } from "./travel";
import { accessPage } from "./access-page";
import { mapsPage } from "./maps-page";
import { cardHtml, drawingSize, FULL_SCREEN, revealCutGoals, type MapCard } from "./map-cards";
import { navigationMode } from "./navigation-mode";
import { picker } from "./picker";
import { escapeHtml } from "./html";
import { loadSettings, openBases, saveSettings } from "./state";
import { NAV_ICONS } from "./ui-icons";
import type { Base, Commodity, Universe } from "./types";

const MAX_ROWS = 40;

/** The extractor's output if it exists, otherwise the bundled sample. */
async function loadUniverse(): Promise<Universe> {
  for (const file of ["data/universe.json", "data/sample.json"]) {
    try {
      const res = await fetch(file);
      if (!res.ok || !res.headers.get("content-type")?.includes("json")) continue;
      const universe: Universe = await res.json();
      // Icon paths are relative to the data file.
      for (const c of [...universe.commodities, ...universe.factions]) if (c.icon) c.icon = new URL(c.icon, res.url).href;
      return universe;
    } catch {
      // Try the next file.
    }
  }
  throw new Error("No data found in public/data/.");
}

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const credits = (n: number) => `${Math.round(n).toLocaleString()} cr`;
/** A duration given in minutes, as "45s", "7m 06s" or "1h 02m". */
const minutes = (n: number) => {
  const total = Math.round(n * 60);
  if (total < 60) return `${total}s`;
  const m = Math.floor(total / 60);
  if (m < 60) return `${m}m ${String(total % 60).padStart(2, "0")}s`;
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`;
};

/** A commodity's icon, or an empty square of the same size when it has none. */
function iconHtml(c: Commodity, size: "small" | "large" = "small"): string {
  return c.icon
    ? `<img class="icon ${size}" src="${escapeHtml(c.icon)}" alt="" loading="lazy" />`
    : `<span class="icon ${size} none" aria-hidden="true"></span>`;
}

async function start() {
  const universe = await loadUniverse();
  const settings = loadSettings(universe);
  const systemName = new Map(universe.systems.map((s) => [s.id, s.name]));
  const basesBySystem = universe.systems
    .map((s) => ({ system: s, bases: universe.bases.filter((b) => b.system === s.id) }))
    .filter((g) => g.bases.length > 0);

  // Access is two independent choices; the open bases are where they cross.
  const factionsOn = new Set(settings.factions);
  const systemsOn = new Set(settings.systems);
  let accessible = openBases(universe, factionsOn, systemsOn);

  const save = () => {
    settings.factions = [...factionsOn];
    settings.systems = [...systemsOn];
    accessible = openBases(universe, factionsOn, systemsOn);
    saveSettings(universe, settings);
  };

  // The pinned top bar wraps on narrow screens; what sticks or scrolls below it needs its height.
  const topbar = $("topbar");
  new ResizeObserver(() =>
    document.documentElement.style.setProperty("--topbar-h", `${topbar.offsetHeight}px`),
  ).observe(topbar);

  // Real flight times replace the estimate, so its settings only show without them.
  $("travel-settings").hidden = Boolean(universe.travel);

  // Invented data must never pass for the real thing.
  if (universe.meta.source === "sample") {
    const badge = $("data-source");
    badge.hidden = false;
    badge.textContent = "Sample data";
    badge.title = universe.meta.note ?? "Invented bases and prices";
  }

  document.querySelectorAll<HTMLElement>("[data-icon]").forEach((el) => {
    el.innerHTML = NAV_ICONS[el.dataset.icon as keyof typeof NAV_ICONS];
  });

  // Ship panel
  picker($("here"), {
    icon: NAV_ICONS.pad,
    label: "Docked at",
    placeholder: "Search a base or system",
    groups: basesBySystem.map((g) => ({
      title: g.system.name,
      options: g.bases.map((b) => ({ value: b.id, name: b.name, icon: placeIcon(b, "inline") })),
    })),
    value: settings.here,
    onPick: (id) => {
      settings.here = id;
      save();
      access.render();
      renderResults();
      showPage();
    },
  });

  const numberInput = (id: string, get: () => number, set: (n: number) => void) => {
    const el = $<HTMLInputElement>(id);
    el.value = String(get());
    el.addEventListener("input", () => {
      const n = Number(el.value);
      if (Number.isFinite(n) && n >= 0) {
        set(n);
        save();
        renderResults();
      }
    });
    return el;
  };

  // Picking a ship fills in its hold; typing another hold size switches to "Custom".
  const ships = universe.ships ?? [];
  const shipClasses = [...new Set(ships.map((s) => s.class ?? "Ships"))];
  const shipPicker = picker($("ship"), {
    icon: NAV_ICONS.ship,
    label: "Ship",
    placeholder: "Search a ship",
    groups: [
      { title: "", options: [{ value: "", name: "Custom ship" }] },
      ...shipClasses.map((cls) => ({
        title: cls,
        options: ships
          .filter((s) => (s.class ?? "Ships") === cls)
          .map((s) => ({ value: s.id, name: s.name, hint: `Full cargo ${s.hold} units` })),
      })),
    ],
    value: settings.ship,
    onPick: (id) => {
      settings.ship = id;
      const ship = ships.find((s) => s.id === id);
      if (ship) {
        settings.hold = ship.hold;
        holdInput.value = String(ship.hold);
      }
      describeShip();
      save();
      renderResults();
    },
  });
  $("ship").hidden = ships.length === 0;
  const describeShip = () => shipPicker.tip(settings.ship ? `Full cargo ${settings.hold} units` : "Custom ship: set its cargo hold");
  describeShip();

  const holdInput = numberInput("hold", () => settings.hold, (n) => {
    settings.hold = n;
    if (settings.ship && ships.find((s) => s.id === settings.ship)?.hold !== n) {
      settings.ship = "";
      shipPicker.set("");
      describeShip();
    }
  });

  numberInput("credits", () => settings.credits, (n) => (settings.credits = n));
  numberInput("min-within", () => settings.travel.minutesWithinSystem, (n) => (settings.travel.minutesWithinSystem = n));
  numberInput("min-jump", () => settings.travel.minutesPerJump, (n) => (settings.travel.minutesPerJump = n));

  const buyHere = $<HTMLInputElement>("buy-here");
  const rankBy = $<HTMLSelectElement>("rank-by");
  rankBy.value = settings.rankBy;
  rankBy.addEventListener("change", () => {
    settings.rankBy = rankBy.value === "profitPerMinute" ? "profitPerMinute" : "profit";
    save();
    renderResults();
  });

  buyHere.checked = settings.buyHereOnly;
  buyHere.addEventListener("change", () => {
    settings.buyHereOnly = buyHere.checked;
    save();
    renderResults();
  });

  // Trip maps: the game map as a graph for tracing paths, and its objects by system for drawing.
  const graph = universe.map ? buildGraph(universe.map.objects) : undefined;
  const mapBySystem = indexMap(universe);

  const access = accessPage({
    universe,
    settings,
    factionsOn,
    systemsOn,
    mapBySystem,
    onChange: () => {
      save();
      renderResults();
    },
    onTab: save,
  });

  const navigation = navigationMode();
  const maps = mapsPage({ universe, settings, mapBySystem, onFullScreen: (map) => navigation.open([map]) });
  $("open-maps").hidden = mapBySystem.size === 0;

  // Pages go by address, so the browser's back button works: #bases, #maps (or #maps/li01), else the trades.
  let page = "";
  const showPage = () => {
    const [name = "", system] = location.hash.slice(1).split("/");
    const next = name === "bases" || (name === "maps" && mapBySystem.size) ? name : "trades";
    $("trades-page").hidden = next !== "trades";
    $("access-page").hidden = next !== "bases";
    $("maps-page").hidden = next !== "maps";
    for (const [id, target] of [["open-bases", "bases"], ["open-maps", "maps"]] as const) {
      next === target ? $(id).setAttribute("aria-current", "page") : $(id).removeAttribute("aria-current");
    }
    if (next === "maps") maps.open(system);
    if (next !== page) window.scrollTo(0, 0);
    page = next;
  };
  window.addEventListener("hashchange", showPage);

  const basesById = new Map(universe.bases.map((b) => [b.id, b]));
  /** The trade the card and maps show: the one clicked in the table, else the best. */
  let selected: string | undefined;
  let shownMaps: MapCard[] = [];
  const routeKey = (r: Route) => `${r.commodity.id}|${r.buyAt.id}|${r.sellAt.id}`;

  $("routes").addEventListener("click", (e) => {
    const row = (e.target as HTMLElement).closest<HTMLTableRowElement>("tr[data-route]");
    if (!row) return;
    selected = row.dataset.route;
    renderResults();
    // In one column the trade is up the page; side by side its maps are already in view.
    if (matchMedia("(max-width: 900px)").matches) $("best").scrollIntoView({ behavior: "smooth" });
  });

  /** One map per system the trip passes through, in the order you fly them. */
  function tripMaps(r: Route): MapCard[] {
    if (!graph) return [];
    const dock = (id: string) => {
      const i = graph.dockPoint.get(id);
      return i === undefined ? undefined : graph.points[i];
    };
    const legs: { steps: Leg["steps"]; load: Leg["load"] }[] = [];
    if (r.buyAt.id !== settings.here) {
      const toBuy = shortestPath(graph, settings.here, r.buyAt.id);
      if (toBuy) legs.push({ steps: toBuy.steps, load: "empty" });
    }
    const toSell = shortestPath(graph, r.buyAt.id, r.sellAt.id);
    if (toSell) legs.push({ steps: toSell.steps, load: "loaded" });

    const order: string[] = [];
    const perSystem = new Map<string, Leg[]>();
    for (const leg of legs) {
      for (const run of bySystemRuns(leg.steps)) {
        if (!perSystem.has(run.system)) order.push(run.system), perSystem.set(run.system, []);
        perSystem.get(run.system)!.push({ steps: run.steps, load: leg.load });
      }
    }

    // Pins for where you are, where you buy and where you sell; one pin per spot.
    const pins = new Map<string, Pin>();
    const pin = (id: string, label: string, role: Pin["role"]) => {
      const object = dock(id);
      if (!object) return;
      const existing = pins.get(object.nickname);
      if (existing) existing.label += ` · ${label}`;
      else pins.set(object.nickname, { object, label, role });
    };
    pin(settings.here, "You", "you");
    pin(r.buyAt.id, "Buy", "buy");
    pin(r.sellAt.id, "Sell", "sell");

    const name = (id: string) => systemName.get(id) ?? id;
    return order.flatMap((system, i): MapCard[] => {
      const data = mapBySystem.get(system);
      if (!data) return [];
      const here = [...pins.values()].filter((p) => p.object.system === system);
      // One goal per system: sell there, or get out. The pins on the map show the rest.
      const sellsHere = r.sellAt.system === system;
      const goal = sellsHere ? `Sell at ${r.sellAt.name}` : "Exit system";
      const legs = perSystem.get(system) ?? [];
      return [{
        step: i + 1,
        name: name(system),
        goal,
        sells: sellsHere,
        draw: (size) => systemMapSvg(data, { legs, pins: here, bases: basesById, systemName: name, size }),
      }];
    });
  }

  // Results
  /** A base with its system underneath, for table cells, and the price when the table is too narrow for its own column. */
  const place = (b: Base, price: number) =>
    `<span class="place-cell">${placeIcon(b)}<span class="place">${escapeHtml(b.name)}<small>${escapeHtml(systemName.get(b.system) ?? b.system)}<span class="narrow-only price"><i> · </i>${price.toLocaleString()} cr</span></small></span></span>`;
  /** A base on one line, for the steps of the top trade. */
  const placeInline = (b: Base) =>
    `<span class="place-inline">${placeIcon(b, "inline")}${escapeHtml(b.name)}</span> <small>${escapeHtml(systemName.get(b.system) ?? b.system)}</small>`;

  function renderResults() {
    let routes = findRoutes(universe, {
      here: settings.here,
      accessible,
      hold: settings.hold,
      credits: settings.credits,
      travel: settings.travel,
      rankBy: settings.rankBy,
    });
    if (settings.buyHereOnly) routes = routes.filter((r) => r.buyAt.id === settings.here);

    const best = $("best");
    const table = $("routes");
    const column = $("trip-maps");
    const scroller = $("trip-scroll");
    if (routes.length === 0) {
      best.innerHTML = `<div class="empty">No profitable trade with these bases. <a href="#bases">Open more bases</a>, or raise your credits or hold.</div>`;
      table.innerHTML = "";
      column.hidden = true;
      return;
    }

    const shown = routes.find((r) => routeKey(r) === selected) ?? routes[0]!;
    const shownKey = routeKey(shown);
    best.innerHTML = bestCard(shown, shown === routes[0]);
    column.hidden = !graph;
    shownMaps = tripMaps(shown);
    scroller.innerHTML = shownMaps.map((m) => cardHtml(m, drawingSize(scroller.clientWidth), FULL_SCREEN)).join("");
    // Another trip starts at its first map.
    const trip = `${settings.here}|${shownKey}`;
    if (column.dataset.trip !== trip) scroller.scrollTop = 0;
    column.dataset.trip = trip;
    // The figure the trades are ranked by comes first; the other one sits after Units.
    const byMinute = settings.rankBy === "profitPerMinute";
    const profitCell = (r: Route, cls: string) => `<td class="num ${cls}">${credits(r.profit)}</td>`;
    const perMinuteCell = (r: Route, cls: string) => `<td class="num ${cls}">${credits(r.profitPerMinute)}</td>`;
    const ranked = (r: Route) => (byMinute ? perMinuteCell(r, "strong") : profitCell(r, "strong"));
    const other = (r: Route) => (byMinute ? profitCell(r, "wide-col") : perMinuteCell(r, "wide-col"));
    const [rankedHead, otherHead] = byMinute ? ["Per min", "Profit"] : ["Profit", "Per min"];
    table.innerHTML = `<table>
      <thead><tr>
        <th class="num">${rankedHead}</th><th>Commodity</th><th>Buy at</th><th class="num wide-col">Buy</th><th>Sell at</th><th class="num wide-col">Sell</th>
        <th class="num wide-col">Units</th><th class="num wide-col">${otherHead}</th><th class="num">Time</th>
      </tr></thead>
      <tbody>${routes
        .slice(0, MAX_ROWS)
        .map(
          (r) => `<tr data-route="${routeKey(r)}" class="${routeKey(r) === shownKey ? "selected" : ""}" title="Show this trade's route">
            ${ranked(r)}
            <td><span class="commodity">${iconHtml(r.commodity)}<span>${escapeHtml(r.commodity.name)}</span>${r.commodity.decaySeconds ? '<span class="perishable" title="Loses a unit every ' + r.commodity.decaySeconds + ' seconds in the hold">perishable</span>' : ""}</span></td>
            <td>${place(r.buyAt, r.buyPrice)}</td>
            <td class="num wide-col">${r.buyPrice.toLocaleString()}</td>
            <td>${place(r.sellAt, r.sellPrice)}</td>
            <td class="num wide-col">${r.sellPrice.toLocaleString()}</td>
            <td class="num wide-col">${r.units}${r.unitsLost ? `<small class="lost" title="Perishable: decays on the way">−${r.unitsLost} decay</small>` : ""}</td>
            ${other(r)}
            <td class="num">${minutes(r.minutesToBuy + r.minutesToSell)}</td>
          </tr>`,
        )
        .join("")}</tbody>
    </table>
    ${routes.length > MAX_ROWS ? `<p class="hint">Showing the top ${MAX_ROWS} of ${routes.length} trades.</p>` : ""}`;
  }

  function bestCard(r: Route, isBest: boolean) {
    const steps = [
      r.minutesToBuy > 0 ? `Fly to ${placeInline(r.buyAt)} <small>${minutes(r.minutesToBuy)}</small>` : "",
      `Buy ${r.units} × ${escapeHtml(r.commodity.name)} at ${r.buyPrice.toLocaleString()} <small>${credits(r.units * r.buyPrice)}</small>`,
      `Fly to ${placeInline(r.sellAt)} <small>${minutes(r.minutesToSell)}</small>`,
      r.unitsLost
        ? `Sell the ${r.units - r.unitsLost} left at ${r.sellPrice.toLocaleString()} <small>${r.unitsLost} decayed on the way · +${credits(r.profit)}</small>`
        : `Sell at ${r.sellPrice.toLocaleString()} <small>+${credits(r.profit)}</small>`,
    ].filter(Boolean);
    return `<article class="best">
      ${isBest ? "" : `<p class="picked">A trade you picked in the table <button type="button" class="link" data-best>Back to the best</button></p>`}
      <div class="best-figures">
        ${iconHtml(r.commodity, "large")}
        <div class="${settings.rankBy === "profit" ? "ranked" : ""}"><span class="label">Profit</span><span class="big">${credits(r.profit)}</span></div>
        <div class="${settings.rankBy === "profitPerMinute" ? "ranked" : ""}"><span class="label">Per minute</span><span class="big">${credits(r.profitPerMinute)}</span></div>
        <div><span class="label">Trip</span><span class="big">${minutes(r.minutesToBuy + r.minutesToSell)}</span></div>
      </div>
      <ol class="steps">${steps.map((s) => `<li>${s}</li>`).join("")}</ol>
    </article>`;
  }

  revealCutGoals($("trip-scroll"));
  // Any map of the trip opens them all.
  $("trip-scroll").addEventListener("click", (e) => {
    if ((e.target as HTMLElement).closest("[data-full-screen]")) navigation.open(shownMaps);
  });
  $("best").addEventListener("click", (e) => {
    if (!(e.target as HTMLElement).closest("[data-best]")) return;
    selected = undefined;
    renderResults();
  });

  access.render();
  renderResults();
  showPage();
}

start().catch((err: Error) => {
  document.body.innerHTML = `<p class="empty">Could not start: ${escapeHtml(err.message)}</p>`;
});
