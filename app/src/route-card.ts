import { credits, goodLabels, iconHtml, minutes, timeSplit } from "./format";
import { escapeHtml } from "./html";
import { placeIcon } from "./place-icons";
import { figures, legMinutes, legProfit, type Route, type RouteLeg } from "./route";
import type { Base, Commodity } from "./types";

export interface Names {
  bases: Map<string, Base>;
  commodities: Map<string, Commodity>;
  systemName: (id: string) => string;
}

export interface CardOptions {
  /** Markup above the figures. */
  heading?: string;
  /** Markup below the legs. */
  actions?: string;
  /** The leg whose maps are showing, if they are this route's. */
  shownLeg?: number;
  /** Legs done, for a route being flown: each leg then gets a tick box. */
  done?: number;
  /** Which figure the plan is ranked by. */
  rankedBy: "profit" | "profitPerMinute";
  /** Names the card for scripts and styles. */
  id: string;
}

/** A route: its figures, then its legs as rows that open their maps. */
export function routeCard(route: Route, names: Names, options: CardOptions): string {
  const f = figures(route);
  const loop = route.kind === "loop";
  const figure = (label: string, value: string, ranked = false, title = "") =>
    `<div class="${ranked ? "ranked" : ""}" ${title ? `title="${escapeHtml(title)}"` : ""}><span class="label">${label}</span><span class="big">${value}</span></div>`;
  return `<article class="best route-card" data-card="${options.id}">
    ${options.heading ?? ""}
    <div class="best-figures">
      ${figure(loop ? "Profit per lap" : "Profit", credits(f.profit), options.rankedBy === "profit")}
      ${figure("Per minute", credits(f.profitPerMinute), options.rankedBy === "profitPerMinute")}
      ${figure(loop ? "Lap" : "Trip", minutes(f.minutes), false, timeSplit(f.minutes, f.hassle))}
      ${f.approach ? figure("To get there", minutes(f.approach), false, "Flown once, so not counted in the figures of a lap") : ""}
    </div>
    <ol class="route-legs">${route.legs.map((leg, i) => legRow(leg, i, names, options)).join("")}</ol>
    ${options.actions ? `<div class="route-actions">${options.actions}</div>` : ""}
  </article>`;
}

const PARTS: Record<RouteLeg["part"], string> = { approach: "get there", main: "", back: "way back" };

function legRow(leg: RouteLeg, i: number, names: Names, { shownLeg, done }: CardOptions): string {
  const base = (id: string) => names.bases.get(id)!;
  const place = (id: string) => `<span class="place-inline">${placeIcon(base(id), "inline")}${escapeHtml(base(id).name)}</span>`;
  const { cargo } = leg;
  const good = cargo && names.commodities.get(cargo.commodity)!;
  const from = names.systemName(base(leg.from).system);
  const to = names.systemName(base(leg.to).system);
  const what = cargo
    ? `Buy ${cargo.units} × ${escapeHtml(good!.name)} at ${cargo.buyPrice.toLocaleString()}, sell ${cargo.unitsLost ? `the ${cargo.units - cargo.unitsLost} left ` : ""}at ${cargo.sellPrice.toLocaleString()} ${goodLabels(good!)}`
    : "Fly empty";
  const isDone = done !== undefined && i < done;
  const number = done === undefined
    ? `<span class="leg-number">${i + 1}</span>`
    : `<input type="checkbox" class="leg-done" data-leg-done="${i}" ${isDone ? "checked" : ""} aria-label="Leg ${i + 1} done" title="${isDone ? "Not done after all" : "Leg done"}" />`;
  return `<li class="leg-row ${isDone ? "done" : ""} ${done === i ? "next" : ""}">
    ${number}
    <button type="button" class="leg-open" data-leg="${i}" ${shownLeg === i ? 'aria-current="true"' : ""} title="Show the maps of this leg">
      ${good ? iconHtml(good) : '<span class="icon small empty-hold" aria-hidden="true">–</span>'}
      <span class="leg-text">
        <span class="leg-way">${place(leg.from)} <span class="leg-to"><span class="leg-arrow">→</span> ${place(leg.to)}</span>${PARTS[leg.part] ? `<span class="leg-part">${PARTS[leg.part]}</span>` : ""}</span>
        <small>${what}</small>
        <small>${escapeHtml(from === to ? from : `${from} → ${to}`)}</small>
      </span>
      <span class="leg-figures">
        <span class="leg-profit">${cargo ? `+${credits(legProfit(leg))}` : ""}</span>
        <small title="${timeSplit(legMinutes(leg), leg.hassle)}">${minutes(legMinutes(leg))}</small>
      </span>
    </button>
  </li>`;
}
