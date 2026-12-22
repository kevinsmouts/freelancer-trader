import "./style.css";
import { accessPage } from "./access-page";
import { goodsPage } from "./goods-page";
import { historyPage } from "./history-page";
import { escapeHtml } from "./html";
import * as logbook from "./logbook";
import { liveLink } from "./live-link";
import { mapsPage } from "./maps-page";
import { navigationMode } from "./navigation-mode";
import { numberField } from "./number-field";
import { picker } from "./picker";
import { placeIcon } from "./place-icons";
import { plannerPage } from "./planner-page";
import type { Names } from "./route-card";
import { loadSettings, openBases, saveSettings } from "./state";
import { indexMap } from "./system-map";
import type { Universe } from "./types";
import { NAV_ICONS } from "./ui-icons";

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

async function start() {
  const universe = await loadUniverse();
  const settings = loadSettings(universe);
  const systemName = new Map(universe.systems.map((s) => [s.id, s.name]));
  const names: Names = {
    bases: new Map(universe.bases.map((b) => [b.id, b])),
    commodities: new Map(universe.commodities.map((c) => [c.id, c])),
    systemName: (id) => systemName.get(id) ?? id,
  };
  const baseGroups = universe.systems
    .map((s) => ({
      title: s.name,
      options: universe.bases.filter((b) => b.system === s.id).map((b) => ({ value: b.id, name: b.name, icon: placeIcon(b, "inline") })),
    }))
    .filter((g) => g.options.length > 0);

  // Access is two independent choices; the open bases are where they cross.
  const factionsOn = new Set(settings.factions);
  const systemsOn = new Set(settings.systems);
  const avoid = new Set(settings.avoid);
  let accessible = openBases(universe, factionsOn, systemsOn);

  const save = () => {
    settings.factions = [...factionsOn];
    settings.systems = [...systemsOn];
    settings.avoid = [...avoid];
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

  // Pages
  const mapBySystem = indexMap(universe);
  const navigation = navigationMode();
  let log = logbook.loadLogbook(universe);
  const setLog = (next: logbook.Logbook) => {
    log = next;
    logbook.saveLogbook(universe, log);
    history.render();
  };
  const planner = plannerPage({
    universe, settings, names, mapBySystem, baseGroups, save, setLog,
    accessible: () => accessible,
    log: () => log,
    onFullScreen: navigation.open,
    creditsAreLive: () => live.mark("credits") === "live",
  });
  const changed = () => {
    save();
    planner.update();
  };
  const access = accessPage({ universe, settings, factionsOn, systemsOn, mapBySystem, onChange: changed, onTab: save });
  const goods = goodsPage({ universe, avoid, onChange: changed });
  const history = historyPage({
    names,
    log: () => log,
    onResume: (id) => {
      setLog(logbook.resumeFlight(log, id));
      location.hash = "";
      showPage();
      planner.showFlight();
    },
    onRemove: (id) => {
      setLog(logbook.removeFlight(log, id));
      planner.update();
    },
    onClearFinished: () => {
      setLog(logbook.clearFinished(log));
      planner.update();
    },
  });
  const maps = mapsPage({ universe, settings, mapBySystem, onFullScreen: (map) => navigation.open([map]) });
  $("open-maps").hidden = mapBySystem.size === 0;

  // Pages go by address, so the browser's back button works: #bases, #goods, #history, #maps (or #maps/li01), else the plans.
  const pages: Record<string, { page: string; link?: string }> = {
    trades: { page: "trades-page" },
    bases: { page: "access-page", link: "open-bases" },
    goods: { page: "goods-page", link: "open-goods" },
    history: { page: "history-page", link: "open-history" },
    maps: { page: "maps-page", link: "open-maps" },
  };
  let page = "";
  function showPage() {
    const [name = "", system] = location.hash.slice(1).split("/");
    const next = name in pages && (name !== "maps" || mapBySystem.size) ? name : "trades";
    for (const [id, { page: section, link }] of Object.entries(pages)) {
      $(section).hidden = id !== next;
      if (link) id === next ? $(link).setAttribute("aria-current", "page") : $(link).removeAttribute("aria-current");
    }
    if (next === "maps") maps.open(system);
    if (next !== page) window.scrollTo(0, 0);
    page = next;
  }
  window.addEventListener("hashchange", showPage);

  // Ship panel
  const herePicker = picker($("here"), {
    icon: NAV_ICONS.pad,
    label: "Current base",
    placeholder: "Search a base or system",
    groups: baseGroups,
    value: settings.here,
    onPick: (id) => {
      settings.here = id;
      live.typed("here");
      changed();
      access.render();
      showPage();
    },
  });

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
      changed();
    },
  });
  $("ship").hidden = ships.length === 0;
  const describeShip = () => shipPicker.tip(settings.ship ? `Full cargo ${settings.hold} units` : "Custom ship: set its cargo hold");
  describeShip();

  const number = (id: string, value: number, set: (n: number) => void) =>
    numberField(id, value, (n) => {
      set(n);
      changed();
    });
  const holdInput = number("hold", settings.hold, (n) => {
    settings.hold = n;
    if (settings.ship && ships.find((s) => s.id === settings.ship)?.hold !== n) {
      settings.ship = "";
      shipPicker.set("");
      describeShip();
    }
  });
  const creditsInput = number("credits", settings.credits, (n) => {
    settings.credits = n;
    live.typed("credits");
  });
  number("min-within", settings.travel.minutesWithinSystem, (n) => (settings.travel.minutesWithinSystem = n));
  number("min-jump", settings.travel.minutesPerJump, (n) => (settings.travel.minutesPerJump = n));

  const live = liveLink({
    settings,
    bases: universe.bases,
    save,
    onChange() {
      herePicker.set(settings.here);
      if (Number(creditsInput.value) !== settings.credits) creditsInput.value = String(settings.credits);
      changed();
      access.render();
    },
    onLanding: (base) => planner.land(base),
    tipHere: herePicker.tip,
  });

  access.render();
  goods.render();
  history.render();
  showPage();
  planner.update();
}

start().catch((err: Error) => {
  document.body.innerHTML = `<p class="empty">Could not start: ${escapeHtml(err.message)}</p>`;
});
