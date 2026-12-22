import type { FactionKind } from "./groups";

/** Line icons on a 24×24 grid, drawn in currentColor like the planet and station ones. */
const svg = (body: string) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

export const NAV_ICONS = {
  /** Landing pad seen at an angle, with an arrow coming down on it. */
  pad: svg(`<ellipse cx="12" cy="17" rx="9.5" ry="4"/><ellipse cx="12" cy="17" rx="4.2" ry="1.6" stroke-opacity=".6"/><path d="M12 2.5v8.5M8.8 8l3.2 3.2L15.2 8"/>`),
  /** Fighter seen from above. */
  ship: svg(`<path d="M12 2.5l2 7.5 7.5 5.5v2.7l-7.5-1.9-.6 4.2h-2.8l-.6-4.2-7.5 1.9v-2.7L10 10z"/>`),
  /** Shipping container. */
  cargo: svg(`<rect x="2" y="6.5" width="20" height="11.5" rx="1"/><path d="M6 9.5V15M10 9.5V15M14 9.5V15M18 9.5V15" stroke-opacity=".7"/>`),
  /** Folded map. */
  map: svg(`<path d="M3 6.2l6-2.7 6 2.7 6-2.7v14.3l-6 2.7-6-2.7-6 2.7z"/><path d="M9 3.5v14.3M15 6.2v14.3" stroke-opacity=".7"/>`),
  /** Corners pointing out, and in. */
  expand: svg(`<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/>`),
  shrink: svg(`<path d="M9 4v5H4M20 9h-5V4M15 20v-5h5M4 15h5v5"/>`),
  chevron: svg(`<path d="M7 10l5 5 5-5"/>`),
  /** Clock with an arrow running back. */
  history: svg(`<path d="M4 5v4.5h4.5"/><path d="M4.6 9.3A8.5 8.5 0 1 1 3.6 13"/><path d="M12 7.5V12l3.2 2"/>`),
  /** Flag on a pole. */
  flag: svg(`<path d="M6 21V4"/><path d="M6 4.5c4-2.4 7 2.4 12 0v8.5c-5 2.4-8-2.4-12 0"/>`),
  /** Coin. */
  credits: svg(`<circle cx="12" cy="12" r="9.2"/><path d="M15 9.2a4.2 4.2 0 1 0 0 5.6M12 5.8v2M12 16.2v2"/>`),
};

/** What stands in for a faction's logo: the game has none for most of them. */
export const FACTION_ICONS: Record<FactionKind, string> = {
  official: svg(`<path d="M12 2.8l7.2 2.6v6c0 4.6-3 8-7.2 9.8-4.2-1.8-7.2-5.2-7.2-9.8v-6z"/><path d="M8.8 11.8l2.3 2.3 4.2-4.4"/>`),
  company: svg(`<path d="M4.5 21V6L13 3v18M13 9l6.5 2.2V21M2.5 21h19M7.5 9.2h2.2M7.5 13h2.2M7.5 16.8h2.2M16.2 14v.1M16.2 17.5v.1"/>`),
  guild: svg(`<path d="M12 2.8l8 4.6v9.2l-8 4.6-8-4.6V7.4z"/><circle cx="12" cy="12" r="3.3"/>`),
  criminal: svg(`<path d="M12 3a8 8 0 0 0-5 14.2V20.5h10v-3.3A8 8 0 0 0 12 3z"/><circle cx="9" cy="11.2" r="1.5"/><circle cx="15" cy="11.2" r="1.5"/><path d="M10.4 20.3v-2.2M13.6 20.3v-2.2"/>`),
  other: svg(`<circle cx="12" cy="12" r="8.5"/><path d="M12 8v4.5M12 16v.1"/>`),
};
