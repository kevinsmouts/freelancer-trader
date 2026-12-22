import { regionOf, REGIONS } from "./groups";
import { escapeHtml } from "./html";
import { drawingSize, FULL_SCREEN, type MapCard } from "./map-cards";
import { placeIcon } from "./place-icons";
import { findPlaces, type PlaceHit } from "./search";
import type { Settings } from "./state";
import { systemMapSvg, systemThumbSvg, type Pin, type SystemMapData } from "./system-map";
import type { Universe } from "./types";

/**
 * Every system's map: a list beside one large map. Searching finds systems and bases, and shows the
 * closest match's system straight away, the base marked on it.
 */
export function mapsPage(options: {
  universe: Universe;
  settings: Settings;
  mapBySystem: Map<string, SystemMapData>;
  onFullScreen: (map: MapCard) => void;
}): { open: (system?: string) => void } {
  const { universe, settings, mapBySystem } = options;
  const $ = (id: string) => document.getElementById(id)!;
  const search = $("map-search") as HTMLInputElement;
  const list = $("map-list");
  const view = $("map-view");

  const systemById = new Map(universe.systems.map((s) => [s.id, s]));
  const basesById = new Map(universe.bases.map((b) => [b.id, b]));
  const systemName = (id: string) => systemById.get(id)?.name ?? id;
  const regionTitle = (id: string) => REGIONS.find((r) => r.prefix === regionOf(id))!.title;
  // In region order, so the arrows and "first match" follow what the list shows.
  const systems = REGIONS.flatMap((r) => universe.systems.filter((s) => regionOf(s.id) === r.prefix && mapBySystem.has(s.id)));

  let system: string | undefined;
  let base: string | undefined;
  let shown: MapCard | undefined;

  const thumbs = new Map<string, string>();
  const thumb = (id: string) => {
    if (!thumbs.has(id)) thumbs.set(id, systemThumbSvg(mapBySystem.get(id)!, basesById));
    return thumbs.get(id)!;
  };

  const row = ({ system: s, bases }: PlaceHit) =>
    `<button type="button" class="map-row" data-system="${s.id}"><span class="mark map">${thumb(s.id)}</span>${escapeHtml(s.name)}</button>` +
    bases
      .map((b) => `<button type="button" class="map-row base-hit" data-system="${s.id}" data-base="${b.id}">${placeIcon(b, "inline")}${escapeHtml(b.name)}</button>`)
      .join("");

  function renderList() {
    const query = search.value.trim();
    const { hits, best } = query ? findPlaces(systems, universe.bases, query) : { hits: systems.map((s) => ({ system: s, bases: [] })), best: undefined };
    list.innerHTML =
      REGIONS.map(({ prefix, title }) => {
        const rows = hits.filter((h) => regionOf(h.system.id) === prefix);
        return rows.length ? `<section><h3>${title}</h3>${rows.map(row).join("")}</section>` : "";
      }).join("") || `<p class="hint">No system or base matches “${escapeHtml(query)}”.</p>`;
    list.scrollTop = 0;
    if (best) show(best.system, best.base);
    else mark();
  }

  /** Highlights the row of what the map shows. */
  function mark(): HTMLElement | undefined {
    const rows = [...list.querySelectorAll<HTMLElement>(".map-row")];
    rows.forEach((r) => r.removeAttribute("aria-current"));
    const current =
      rows.find((r) => r.dataset.system === system && r.dataset.base === base) ?? rows.find((r) => r.dataset.system === system);
    current?.setAttribute("aria-current", "true");
    return current;
  }

  function show(nextSystem: string, nextBase?: string) {
    system = nextSystem;
    base = nextBase;
    const data = mapBySystem.get(system)!;
    const pins = new Map<string, Pin>();
    const pin = (id: string, label: string, role: Pin["role"]) => {
      const object = data.objects.find((o) => o.kind === "base" && o.docksAt === id);
      if (!object) return;
      const there = pins.get(object.nickname);
      pins.set(object.nickname, { object, label: there ? `${there.label} · ${label}` : label, role });
    };
    pin(settings.here, base === settings.here ? "You" : `You · ${basesById.get(settings.here)?.name}`, "you");
    if (base) pin(base, basesById.get(base)!.name, "found");
    const name = systemName(system);
    const region = regionTitle(system);
    shown = { name, goal: region, draw: (size) => systemMapSvg(data, { legs: [], pins: [...pins.values()], bases: basesById, systemName, size }) };
    view.innerHTML = `<h2 class="map-title">${escapeHtml(name)} <small>${region}</small></h2>
      <div class="map-frame">${shown.draw(drawingSize(view.clientWidth))}${FULL_SCREEN}</div>`;
    mark();
    // Same page, so no new step for the back button: it leads out of the maps.
    if (location.hash.startsWith("#maps")) history.replaceState(null, "", `#maps/${system}`);
  }

  view.addEventListener("click", (e) => {
    if (shown && (e.target as HTMLElement).closest("[data-full-screen]")) options.onFullScreen(shown);
  });
  search.addEventListener("input", renderList);
  search.addEventListener("keydown", (e) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const rows = [...list.querySelectorAll<HTMLElement>(".map-row")];
    const at = rows.findIndex((r) => r.hasAttribute("aria-current"));
    const next = rows[Math.max(0, Math.min(rows.length - 1, at + (e.key === "ArrowDown" ? 1 : -1)))];
    if (!next) return;
    show(next.dataset.system!, next.dataset.base);
    reveal(next);
  });
  list.addEventListener("click", (e) => {
    const hit = (e.target as HTMLElement).closest<HTMLElement>(".map-row");
    if (hit) show(hit.dataset.system!, hit.dataset.base);
  });

  /** Scrolls the list, never the page, so a row shows. */
  function reveal(el: HTMLElement) {
    const margin = 40;
    if (el.offsetTop < list.scrollTop + margin) list.scrollTop = el.offsetTop - margin;
    const bottom = el.offsetTop + el.offsetHeight;
    if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight + margin;
  }

  return {
    /** Shows the page's map: the system asked for, else the last one looked at, else where the player is. */
    open(asked) {
      const target = [asked, system, basesById.get(settings.here)?.system, systems[0]?.id].find((id) => id && mapBySystem.has(id));
      if (!target) return;
      if (!list.childElementCount) renderList();
      show(target, target === system ? base : undefined);
      const current = mark();
      if (current) reveal(current);
      if (matchMedia("(pointer: fine)").matches) search.focus({ preventScroll: true });
    },
  };
}
