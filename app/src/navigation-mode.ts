import { cardHtml, drawingSize, revealCutGoals, type MapCard } from "./map-cards";
import { bestTiles } from "./tiles";
import { NAV_ICONS } from "./ui-icons";

const GAP = 10;
/** Height of a caption in this mode; the style sheet uses the same figure. */
const CAPTION = 36;

/** Full-screen maps: every map given, as tiles as large as the window allows. Escape closes it. */
export function navigationMode(): { open: (maps: MapCard[]) => void } {
  const dialog = document.createElement("dialog");
  dialog.className = "nav-mode";
  dialog.setAttribute("aria-label", "Navigation mode");
  dialog.innerHTML = `<div class="nav-tiles"></div>
    <button type="button" class="map-button" aria-label="Exit full screen" title="Exit full screen">${NAV_ICONS.shrink}</button>`;
  document.body.append(dialog);
  const tiles = dialog.querySelector<HTMLElement>(".nav-tiles")!;
  let maps: MapCard[] = [];

  function layOut() {
    if (!dialog.open || !maps.length) return;
    const { columns, size } = bestTiles(maps.length, tiles.clientWidth, tiles.clientHeight, { gap: GAP, caption: CAPTION, min: 180 });
    tiles.style.gridTemplateColumns = `repeat(${columns}, ${size}px)`;
    tiles.innerHTML = maps.map((m) => cardHtml(m, drawingSize(size))).join("");
  }

  new ResizeObserver(layOut).observe(tiles);
  revealCutGoals(tiles);
  dialog.querySelector("button")!.addEventListener("click", () => dialog.close());

  return {
    open(next) {
      maps = next;
      dialog.showModal();
      layOut();
      tiles.scrollTop = 0;
    },
  };
}
