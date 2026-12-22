import { factionKind, FACTION_GROUPS, regionOf, REGIONS } from "./groups";
import { escapeHtml } from "./html";
import { matches as textMatches } from "./search";
import { placeIcon } from "./place-icons";
import { tradingFactions, tradingSystems, type PickerTab, type Settings } from "./state";
import { systemThumbSvg, type SystemMapData } from "./system-map";
import type { Base, Faction, StarSystem, Universe } from "./types";
import { FACTION_ICONS } from "./ui-icons";

/**
 * The page where the player says which factions let them dock and which systems they can reach,
 * and sees the bases that opens.
 */
export function accessPage(options: {
  universe: Universe;
  settings: Settings;
  factionsOn: Set<string>;
  systemsOn: Set<string>;
  mapBySystem: Map<string, SystemMapData>;
  /** The ticked factions or systems changed. */
  onChange: () => void;
  /** The player looked at another list. */
  onTab: () => void;
}): { render: () => void } {
  const { universe, settings, factionsOn, systemsOn, onChange, onTab } = options;
  const $ = (id: string) => document.getElementById(id)!;
  const factionById = new Map(universe.factions.map((f) => [f.id, f]));
  const systemName = new Map(universe.systems.map((s) => [s.id, s.name]));
  const basesById = new Map(universe.bases.map((b) => [b.id, b]));
  const factionName = (id: string) => factionById.get(id)?.name ?? id;

  const factions = tradingFactions(universe).sort((a, b) => a.name.localeCompare(b.name));
  const systems = tradingSystems(universe);
  const choices = { factions: { on: factionsOn, items: factions }, systems: { on: systemsOn, items: systems } };
  let search = "";

  const list = $("base-list");
  const tabButtons = document.querySelectorAll<HTMLButtonElement>("[data-tab]");

  $("base-search").addEventListener("input", (e) => {
    search = (e.target as HTMLInputElement).value.trim();
    render();
  });
  tabButtons.forEach((btn) =>
    btn.addEventListener("click", () => {
      settings.pickerTab = btn.dataset.tab as PickerTab;
      onTab();
      render();
    }),
  );
  // All / None act on the items the search leaves showing in the current list.
  document.querySelectorAll<HTMLButtonElement>("[data-select]").forEach((btn) =>
    btn.addEventListener("click", () => {
      if (settings.pickerTab === "bases") return;
      const { on, items } = choices[settings.pickerTab];
      for (const item of items.filter(matches)) btn.dataset.select === "all" ? on.add(item.id) : on.delete(item.id);
      onChange();
      render();
    }),
  );
  list.addEventListener("change", (e) => {
    const id = (e.target as HTMLInputElement).dataset.item;
    if (!id || settings.pickerTab === "bases") return;
    const { on } = choices[settings.pickerTab];
    (e.target as HTMLInputElement).checked ? on.add(id) : on.delete(id);
    onChange();
    render();
    // The list was redrawn: put the keyboard back where it was.
    list.querySelector<HTMLInputElement>(`[data-item="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
  });

  const matches = (item: { name: string }) => textMatches(item.name, search);

  /** A faction's emblem from the game, or a symbol for the kind of faction it is. */
  const factionMark = (f: Faction) => {
    const kind = factionKind(f.id);
    return f.icon
      ? `<span class="mark emblem"><img src="${escapeHtml(f.icon)}" alt="" /></span>`
      : `<span class="mark ${kind}">${FACTION_ICONS[kind]}</span>`;
  };

  const thumbs = new Map<string, string>();
  const systemMark = (s: StarSystem) => {
    if (!thumbs.has(s.id)) {
      const data = options.mapBySystem.get(s.id);
      thumbs.set(s.id, data ? `<span class="mark map">${systemThumbSvg(data, basesById)}</span>` : "");
    }
    return thumbs.get(s.id)!;
  };

  /** One tickable faction or system, with how many of its bases the other list leaves open. */
  function card(tab: "factions" | "systems", item: Faction | StarSystem, mark: string) {
    const isFaction = tab === "factions";
    const on = choices[tab].on.has(item.id);
    const bases = universe.bases.filter((b) => (isFaction ? b.faction : b.system) === item.id);
    const reachable = bases.filter((b) => (isFaction ? systemsOn.has(b.system) : factionsOn.has(b.faction)));
    const where = [...new Set(bases.map((b) => (isFaction ? systemName.get(b.system) ?? b.system : factionName(b.faction))))];
    return `<label class="access-card ${on ? "" : "off"}">
      <input type="checkbox" data-item="${item.id}" ${on ? "checked" : ""} />
      ${mark}
      <span class="access-text">
        <span class="access-name">${escapeHtml(item.name)}${bases.some((b) => b.id === settings.here) ? '<span class="you">you</span>' : ""}</span>
        <span class="access-where" title="${escapeHtml(where.join(", "))}">${escapeHtml(where.join(", "))}</span>
      </span>
      <span class="count" title="Bases the ${isFaction ? "systems" : "factions"} list leaves open, of all its bases">${reachable.length}/${bases.length}</span>
    </label>`;
  }

  /** Titled groups of cards; a lone group needs no title. */
  function grouped(groups: { title: string; cards: string[] }[]) {
    const filled = groups.filter((g) => g.cards.length);
    return filled
      .map((g) => `<section class="access-group">${filled.length > 1 ? `<h3>${g.title}</h3>` : ""}<div class="access-grid">${g.cards.join("")}</div></section>`)
      .join("");
  }

  const factionsView = () =>
    grouped(
      FACTION_GROUPS.map(({ kind, title }) => ({
        title,
        cards: factions.filter((f) => factionKind(f.id) === kind && matches(f)).map((f) => card("factions", f, factionMark(f))),
      })),
    );

  const systemsView = () =>
    grouped(
      REGIONS.map(({ prefix, title }) => ({
        title,
        cards: systems.filter((s) => regionOf(s.id) === prefix && matches(s)).map((s) => card("systems", s, systemMark(s))),
      })),
    );

  /** Every base by system, the closed ones dimmed with the reason. */
  const basesView = () =>
    systems
      .map((sys) => {
        const bases = universe.bases.filter(
          (b) => b.system === sys.id && textMatches(`${b.name} ${sys.name} ${factionName(b.faction)}`, search),
        );
        return bases.length ? `<section class="base-group"><h3>${escapeHtml(sys.name)}</h3>${bases.map(baseRow).join("")}</section>` : "";
      })
      .join("");

  function baseRow(b: Base) {
    const reasons = [factionsOn.has(b.faction) ? "" : "faction", systemsOn.has(b.system) ? "" : "system"].filter(Boolean);
    const isHere = b.id === settings.here;
    const closed = reasons.length > 0 && !isHere;
    return `<div class="base ${closed ? "off" : ""} ${isHere ? "here" : ""}">
      <span class="state" aria-hidden="true">${closed ? "–" : "✓"}</span>
      <span class="base-name">${placeIcon(b, "inline")}${escapeHtml(b.name)}</span>
      ${isHere ? '<span class="you">you</span>' : closed ? `<span class="why">${reasons.join(" and ")} off</span>` : ""}
      <span class="faction">${escapeHtml(factionName(b.faction))}</span>
    </div>`;
  }

  function render() {
    const tab = settings.pickerTab;
    tabButtons.forEach((btn) => btn.setAttribute("aria-pressed", String(btn.dataset.tab === tab)));
    $("picker-quick").hidden = tab === "bases";
    list.classList.toggle("bases", tab === "bases");
    list.innerHTML =
      (tab === "bases" ? basesView() : tab === "factions" ? factionsView() : systemsView()) ||
      `<p class="hint">Nothing matches “${escapeHtml(search)}”.</p>`;

    const open = universe.bases.filter((b) => b.id === settings.here || (factionsOn.has(b.faction) && systemsOn.has(b.system))).length;
    $("open-count").textContent = `${open} / ${universe.bases.length}`;
    $("tab-factions").textContent = `${factionsOn.size}/${factions.length}`;
    $("tab-systems").textContent = `${systemsOn.size}/${systems.length}`;
    $("tab-bases").textContent = String(open);
  }

  return { render };
}
