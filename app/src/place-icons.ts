import type { Base } from "./types";

/**
 * Line icons for the two kinds of base, drawn in currentColor on a 24×24 grid.
 * Planet: a ringed world, the ring's back half dimmed behind it.
 * Station: a spoked ring around a hub, on a truss between two solar panels.
 */
const PLANET = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
  <path d="M3.2 12a8.8 3 0 0 1 17.6 0" transform="rotate(-20 12 12)" stroke-opacity=".45"/>
  <circle cx="12" cy="12" r="5.6" fill="var(--place-icon-bg)"/>
  <circle cx="12" cy="12" r="5.6" fill="currentColor" fill-opacity=".16"/>
  <path d="M7.4 10.4c2.6 1 6 1.1 9.1.2" stroke-opacity=".5" stroke-width="1.1"/>
  <path d="M3.2 12a8.8 3 0 0 0 17.6 0" transform="rotate(-20 12 12)"/>
</svg>`;

const STATION = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
  <path d="M5 12h14" stroke-opacity=".6"/>
  <rect x="1.5" y="8" width="3.5" height="8" rx=".6" fill="currentColor" fill-opacity=".16"/>
  <rect x="19" y="8" width="3.5" height="8" rx=".6" fill="currentColor" fill-opacity=".16"/>
  <circle cx="12" cy="12" r="5.2"/>
  <path d="M12 6.8v3.3M12 13.9v3.3" stroke-opacity=".6"/>
  <circle cx="12" cy="12" r="1.9" fill="currentColor" fill-opacity=".3"/>
</svg>`;

export function placeIcon(base: Base, size: "round" | "inline" = "round"): string {
  const kind = base.kind ?? "station";
  const label = kind === "planet" ? "Planet" : "Station";
  return `<span class="place-icon ${kind} ${size}" role="img" aria-label="${label}" title="${label}">${kind === "planet" ? PLANET : STATION}</span>`;
}
