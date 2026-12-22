import { baseFinder, fieldMark, listenToBridge, takeLive, type FieldMark, type LiveField } from "./live";
import type { LiveState, LiveStatus } from "./live-state";
import type { Settings } from "./state";
import type { Base } from "./types";

const STATUS: Record<LiveStatus | "lost", { text: string; title: string }> = {
  live: { text: "Game linked", title: "Your base and credits come from the running game" },
  idle: { text: "No game loaded", title: "Freelancer is running. Load a single-player game to link it" },
  closed: { text: "Game not running", title: "Start Freelancer on the computer that runs the bridge" },
  unsupported: { text: "Unknown game version", title: "The bridge doesn't read a version of Freelancer it doesn't know" },
  denied: { text: "Game can't be read", title: "If Freelancer runs as administrator, start the bridge as administrator too" },
  lost: { text: "Bridge not answering", title: "Its window on the game computer may be closed" },
};

const TIPS: Record<FieldMark, string> = { none: "", live: " · live", stale: " · last known", pinned: " · typed by you" };

/** Keeps the top bar in step with the running game, and shows where each value comes from. */
export function liveLink(options: {
  settings: Settings;
  bases: Base[];
  save: () => void;
  /** A setting took a new value from the game. */
  onChange: () => void;
  onLanding: (base: string) => void;
  tipHere: (text: string) => void;
}): { typed: (field: LiveField) => void; mark: (field: LiveField) => FieldMark } {
  const { settings } = options;
  const $ = (id: string) => document.getElementById(id)!;
  const findBase = baseFinder(options.bases);
  /** Undefined until a bridge answers. */
  let status: LiveStatus | "lost" | undefined;
  let latest: LiveState["player"];

  const mark = (field: LiveField) => fieldMark(settings.sources[field], status === "live");

  function render() {
    const badge = $("game-link");
    badge.hidden = !status;
    if (status) {
      badge.textContent = STATUS[status].text;
      badge.title = STATUS[status].title;
      badge.classList.toggle("good", status === "live");
      badge.classList.toggle("warn", status === "unsupported" || status === "denied" || status === "lost");
    }
    $("here").dataset.live = mark("here");
    options.tipHere(`Current base${TIPS[mark("here")]}`);
    $("credits-field").dataset.live = mark("credits");
    $("credits-field").dataset.tip = `Credits${TIPS[mark("credits")]}`;
    for (const field of ["here", "credits"] as const) $(`${field}-live`).hidden = mark(field) !== "pinned";
  }

  function take() {
    if (!latest) return;
    const { changed, landedAt } = takeLive(settings, latest, findBase(latest.lastBase));
    options.save();
    render();
    if (changed) options.onChange();
    if (landedAt) options.onLanding(landedAt);
  }

  for (const field of ["here", "credits"] as const) {
    $(`${field}-live`).title = "Go back to the value from the game";
    $(`${field}-live`).addEventListener("click", () => {
      settings.sources[field] = "game";
      take();
    });
  }

  listenToBridge((state) => {
    status = state?.status ?? "lost";
    latest = state?.player;
    render();
    take();
  });
  render();

  return {
    mark,
    /** The player set a field by hand: over a live value that pins it. The caller saves. */
    typed(field) {
      settings.sources[field] = status === "live" ? "pinned" : "typed";
      render();
    },
  };
}
