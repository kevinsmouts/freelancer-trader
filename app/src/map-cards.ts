import { escapeHtml } from "./html";
import { NAV_ICONS } from "./ui-icons";

/** One system's map with its caption, ready to be drawn at any size. */
export interface MapCard {
  /** Place in the flying order; none for a map on its own. */
  step?: number;
  name: string;
  /** What to do there, or a detail such as the region. */
  goal: string;
  sells?: boolean;
  /** The map as an SVG, `size` picture units across. */
  draw: (size: number) => string;
}

/** The icon button in a map's bottom right corner. */
export const FULL_SCREEN = `<button type="button" class="map-button" data-full-screen aria-label="Full screen" title="Full screen">${NAV_ICONS.expand}</button>`;

/** A card; `button` is markup laid over the map. */
export const cardHtml = (c: MapCard, size: number, button = "") => `<figure class="map-card">
    <figcaption>${c.step ? `<span class="map-step">${c.step}</span>` : ""}${escapeHtml(c.name)}<small class="goal ${c.sells ? "sell" : ""}" data-full="${escapeHtml(c.goal)}"><span>${escapeHtml(c.goal)}</span></small></figcaption>
    ${c.draw(size)}${button}
  </figure>`;

/** Picture units for a map shown `width` pixels wide: labels stay readable when small and spread out when large. */
export const drawingSize = (width: number) => Math.min(620, Math.max(300, width));

/** A caption too long for its line ends in an ellipsis; hovering it then shows the full text. */
export function revealCutGoals(root: HTMLElement) {
  root.addEventListener("mouseover", (e) => {
    const goal = (e.target as HTMLElement).closest<HTMLElement>(".goal");
    const text = goal?.firstElementChild;
    if (goal && text) goal.classList.toggle("cut", text.scrollWidth > text.clientWidth);
  });
}
