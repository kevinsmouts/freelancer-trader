import { credits, goodLabels, iconHtml } from "./format";
import { escapeHtml } from "./html";
import { matches } from "./search";
import type { Commodity, Universe } from "./types";

/** The page where the player ticks the goods they are willing to carry, with what to know about each. */
export function goodsPage(options: { universe: Universe; avoid: Set<string>; onChange: () => void }): { render: () => void } {
  const { universe, avoid, onChange } = options;
  const $ = (id: string) => document.getElementById(id)!;
  const factionName = new Map(universe.factions.map((f) => [f.id, f.name]));
  const list = $("goods-list");
  let search = "";

  // Data extracted before the app read contraband doesn't say either way; that must not pass for "legal".
  const contrabandKnown = universe.commodities.some((c) => c.scannedBy);
  const isContraband = (c: Commodity) => Boolean(c.scannedBy?.length);
  $("goods-unknown").hidden = contrabandKnown;
  $("skip-contraband").hidden = !universe.commodities.some(isContraband);

  /** The widest gap between a price you can buy at and one you can sell at. */
  const bestMargin = new Map(
    universe.commodities.map((c) => {
      const entries = universe.market.filter((m) => m.commodity === c.id);
      const buys = entries.filter((m) => m.sells).map((m) => m.price);
      return [c.id, buys.length ? Math.max(0, Math.max(...entries.map((m) => m.price)) - Math.min(...buys)) : 0];
    }),
  );
  const byMargin = (a: Commodity, b: Commodity) => bestMargin.get(b.id)! - bestMargin.get(a.id)! || a.name.localeCompare(b.name);

  const groups = [
    {
      title: "Contraband, most hunted first",
      goods: universe.commodities.filter(isContraband).sort((a, b) => b.scannedBy!.length - a.scannedBy!.length || byMargin(a, b)),
    },
    { title: "Perishable", goods: universe.commodities.filter((c) => !isContraband(c) && c.decaySeconds).sort((a, b) => a.decaySeconds! - b.decaySeconds! || byMargin(a, b)) },
    { title: "Other goods, best margin first", goods: universe.commodities.filter((c) => !isContraband(c) && !c.decaySeconds).sort(byMargin) },
  ];

  $("goods-search").addEventListener("input", (e) => {
    search = (e.target as HTMLInputElement).value.trim();
    render();
  });
  const set = (goods: Commodity[], carry: boolean) => {
    for (const c of goods) carry ? avoid.delete(c.id) : avoid.add(c.id);
    onChange();
    render();
  };
  const shown = () => universe.commodities.filter((c) => matches(c.name, search));
  $("carry-all").addEventListener("click", () => set(shown(), true));
  $("carry-none").addEventListener("click", () => set(shown(), false));
  $("skip-contraband").addEventListener("click", () => set(universe.commodities.filter(isContraband), false));
  list.addEventListener("change", (e) => {
    const box = e.target as HTMLInputElement;
    const good = universe.commodities.find((c) => c.id === box.dataset.good);
    if (!good) return;
    set([good], box.checked);
    // The list was redrawn: put the keyboard back where it was.
    list.querySelector<HTMLInputElement>(`[data-good="${CSS.escape(good.id)}"]`)?.focus({ preventScroll: true });
  });

  function card(c: Commodity) {
    const carry = !avoid.has(c.id);
    const facts = [
      isContraband(c) ? `Scanned for by ${c.scannedBy!.map((id) => factionName.get(id) ?? id).join(", ")}` : "",
      c.decaySeconds ? `Loses a unit every ${c.decaySeconds} s` : "",
      `Up to ${credits(bestMargin.get(c.id)!)} a unit`,
    ].filter(Boolean).join(" · ");
    return `<label class="access-card ${carry ? "" : "off"}">
      <input type="checkbox" data-good="${escapeHtml(c.id)}" ${carry ? "checked" : ""} />
      ${iconHtml(c)}
      <span class="access-text">
        <span class="access-name">${escapeHtml(c.name)} ${goodLabels(c)}</span>
        <span class="access-where" title="${escapeHtml(facts)}">${escapeHtml(facts)}</span>
      </span>
    </label>`;
  }

  function render() {
    list.innerHTML =
      groups
        .map(({ title, goods }) => ({ title, cards: goods.filter((c) => matches(c.name, search)).map(card) }))
        .filter((g) => g.cards.length)
        .map((g) => `<section><h3>${g.title}</h3><div class="access-grid">${g.cards.join("")}</div></section>`)
        .join("") || `<p class="hint">Nothing matches “${escapeHtml(search)}”.</p>`;
    const carried = universe.commodities.length - avoid.size;
    $("goods-count").textContent = avoid.size ? `${carried} / ${universe.commodities.length}` : "All";
  }

  return { render };
}
