import { credits, minutes } from "./format";
import { escapeHtml } from "./html";
import { lapsDone, type FlownRoute, type Logbook } from "./logbook";
import { figures, stopsOf } from "./route";
import type { Names } from "./route-card";

const KINDS = { trade: "Single trade", loop: "Loop", "go-to": "Go to" };

/** The page listing the routes the player chose to fly, to go back to one or clear them out. */
export function historyPage(options: {
  names: Names;
  log: () => Logbook;
  onResume: (id: string) => void;
  onRemove: (id: string) => void;
  onClearFinished: () => void;
}): { render: () => void } {
  const { names, log } = options;
  const list = document.getElementById("history-list")!;
  const clear = document.getElementById("clear-finished")!;
  const date = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

  clear.addEventListener("click", options.onClearFinished);
  list.addEventListener("click", (e) => {
    const button = (e.target as HTMLElement).closest<HTMLElement>("[data-resume], [data-remove]");
    if (button?.dataset.resume) options.onResume(button.dataset.resume);
    if (button?.dataset.remove) options.onRemove(button.dataset.remove);
  });

  function row(e: FlownRoute) {
    const f = figures(e.route);
    const way = stopsOf(e.route.legs).map((id) => escapeHtml(names.bases.get(id)!.name)).join(' <span class="leg-arrow">→</span> ');
    const laps = lapsDone(e);
    const progress = [
      KINDS[e.route.kind],
      date.format(e.startedAt),
      e.route.kind === "loop" ? `${laps} lap${laps === 1 ? "" : "s"} done` : "",
      e.finishedAt ? "" : `leg ${Math.min(e.done + 1, e.route.legs.length)} of ${e.route.legs.length}`,
      `${credits(f.profit)}${e.route.kind === "loop" ? " a lap" : ""} in ${minutes(f.minutes)}`,
    ].filter(Boolean).join(" · ");
    const isCurrent = e.id === log().current;
    return `<li class="history-row">
      <span class="history-text"><span class="history-way">${way}${isCurrent ? ' <span class="you">flying</span>' : ""}</span><small>${progress}</small></span>
      <button type="button" class="plain-button" data-resume="${escapeHtml(e.id)}">${isCurrent || e.finishedAt ? "Show" : "Resume"}</button>
      <button type="button" class="plain-button" data-remove="${escapeHtml(e.id)}" aria-label="Remove from the history">Remove</button>
    </li>`;
  }

  function render() {
    const { entries } = log();
    const groups = [
      { title: "Under way", rows: entries.filter((e) => !e.finishedAt) },
      { title: "Done", rows: entries.filter((e) => e.finishedAt) },
    ].filter((g) => g.rows.length);
    clear.hidden = !entries.some((e) => e.finishedAt);
    list.innerHTML = groups.length
      ? groups.map((g) => `<section><h3>${g.title}</h3><ul class="history-rows">${g.rows.map(row).join("")}</ul></section>`).join("")
      : `<div class="empty">No routes yet. Press “Fly this” on a plan and it is kept here.</div>`;
  }

  return { render };
}
