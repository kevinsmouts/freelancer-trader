import { escapeHtml } from "./html";
import type { Commodity } from "./types";

export const credits = (n: number) => `${Math.round(n).toLocaleString()} cr`;

/** A duration given in minutes, as "45s", "7m 06s" or "1h 02m". */
export const minutes = (n: number) => {
  const total = Math.round(n * 60);
  if (total < 60) return `${total}s`;
  const m = Math.floor(total / 60);
  if (m < 60) return `${m}m ${String(total % 60).padStart(2, "0")}s`;
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`;
};

/** Hover text for a duration: what's flying and what's hassle. */
export const timeSplit = (total: number, hassle: number) => `${minutes(total - hassle)} flying + ${minutes(hassle)} hassle`;

/** A commodity's icon, or an empty square of the same size when it has none. */
export const iconHtml = (c: Commodity | undefined, size: "small" | "large" = "small") =>
  c?.icon
    ? `<img class="icon ${size}" src="${escapeHtml(c.icon)}" alt="" loading="lazy" />`
    : `<span class="icon ${size} none" aria-hidden="true"></span>`;

/** Labels for what makes a good awkward to carry. */
export const goodLabels = (c: Commodity) =>
  (c.scannedBy?.length ? '<span class="good-label contraband" title="Lawful factions scan ships for it">contraband</span>' : "") +
  (c.decaySeconds ? `<span class="good-label perishable" title="Loses a unit every ${c.decaySeconds} seconds">perishable</span>` : "");
