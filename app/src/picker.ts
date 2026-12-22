import { escapeHtml } from "./html";
import { matches } from "./search";
import { NAV_ICONS } from "./ui-icons";

export interface PickerOption {
  value: string;
  name: string;
  /** Markup before the name. */
  icon?: string;
  /** Hover text. */
  hint?: string;
}

export interface PickerGroup {
  /** Heading above the options; "" for none. Searching for it finds the whole group. */
  title: string;
  options: PickerOption[];
}

/**
 * A field that opens a searchable, grouped list right below itself, in place of the browser's own
 * drop-down. The keyboard stays in the search box; the arrows move through the list.
 */
export function picker(
  root: HTMLElement,
  options: {
    icon: string;
    label: string;
    placeholder: string;
    groups: PickerGroup[];
    value: string;
    onPick: (value: string) => void;
  },
): { set: (value: string) => void; tip: (text: string) => void } {
  const { groups, label } = options;
  const all = groups.flatMap((g) => g.options);
  const listId = `${root.id}-list`;
  let value = options.value;
  /** The options showing, in order, and which one Enter would pick. */
  let shown: PickerOption[] = [];
  let active = 0;

  root.classList.add("picker");
  root.innerHTML = `<button type="button" class="icon-field picker-field" aria-haspopup="listbox" aria-expanded="false" data-tip="${escapeHtml(label)}">
      <span class="nav-icon">${options.icon}</span><span class="picker-value"></span><span class="picker-chevron">${NAV_ICONS.chevron}</span>
    </button>
    <div class="picker-pop" hidden>
      <input type="search" class="picker-search" placeholder="${escapeHtml(options.placeholder)}" aria-label="${escapeHtml(options.placeholder)}"
        role="combobox" aria-expanded="true" aria-autocomplete="list" aria-controls="${listId}" autocomplete="off" spellcheck="false" />
      <div class="picker-list" id="${listId}" role="listbox" aria-label="${escapeHtml(label)}"></div>
    </div>`;
  const field = root.querySelector<HTMLButtonElement>(".picker-field")!;
  const pop = root.querySelector<HTMLElement>(".picker-pop")!;
  const search = root.querySelector<HTMLInputElement>(".picker-search")!;
  const list = root.querySelector<HTMLElement>(".picker-list")!;

  const set = (next: string) => {
    value = next;
    const name = all.find((o) => o.value === value)?.name ?? "";
    root.querySelector(".picker-value")!.textContent = name;
    field.setAttribute("aria-label", `${label}: ${name}`);
  };

  function render() {
    shown = [];
    const html = groups.map((g) => {
      const found = g.options.filter((o) => matches(`${o.name} ${g.title}`, search.value));
      if (!found.length) return "";
      const rows = found.map((o) => {
        const i = shown.push(o) - 1;
        return `<div class="picker-option" role="option" id="${listId}-${i}" data-index="${i}" aria-selected="${o.value === value}" ${o.hint ? `title="${escapeHtml(o.hint)}"` : ""}>${o.icon ?? ""}<span>${escapeHtml(o.name)}</span></div>`;
      });
      return `<div role="group" ${g.title ? `aria-label="${escapeHtml(g.title)}"` : ""}>${g.title ? `<div class="picker-group" aria-hidden="true">${escapeHtml(g.title)}</div>` : ""}${rows.join("")}</div>`;
    });
    list.innerHTML = html.join("") || `<p class="picker-none">Nothing matches “${escapeHtml(search.value)}”.</p>`;
  }

  /** Highlights an option and scrolls the list, never the page, to show it. */
  function activate(i: number, scroll: "none" | "nearest" | "center" = "nearest") {
    list.querySelector(".active")?.classList.remove("active");
    active = i;
    const row = document.getElementById(`${listId}-${i}`);
    if (!row) return search.removeAttribute("aria-activedescendant");
    row.classList.add("active");
    search.setAttribute("aria-activedescendant", row.id);
    const heading = 30; // the group's title stays pinned over the top of the list
    if (scroll === "center") list.scrollTop = row.offsetTop - list.clientHeight / 2;
    if (scroll !== "nearest") return;
    if (row.offsetTop < list.scrollTop + heading) list.scrollTop = row.offsetTop - heading;
    const bottom = row.offsetTop + row.offsetHeight;
    if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight;
  }

  function open() {
    pop.hidden = false;
    field.setAttribute("aria-expanded", "true");
    search.value = "";
    render();
    activate(Math.max(0, shown.findIndex((o) => o.value === value)), "center");
    search.focus({ preventScroll: true });
  }
  function close(refocus: boolean) {
    pop.hidden = true;
    field.setAttribute("aria-expanded", "false");
    if (refocus) field.focus({ preventScroll: true });
  }
  function pick(option: PickerOption | undefined) {
    if (!option) return;
    close(true);
    if (option.value === value) return;
    set(option.value);
    options.onPick(option.value);
  }

  field.addEventListener("click", () => (pop.hidden ? open() : close(true)));
  field.addEventListener("keydown", (e) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    if (pop.hidden) open();
  });
  search.addEventListener("input", () => {
    render();
    list.scrollTop = 0;
    activate(0, "none");
  });
  search.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") activate(Math.min(active + 1, shown.length - 1));
    else if (e.key === "ArrowUp") activate(Math.max(active - 1, 0));
    else if (e.key === "Enter") pick(shown[active]);
    else if (e.key === "Escape") close(true);
    else return;
    e.preventDefault();
  });
  const optionAt = (e: Event) => (e.target as HTMLElement).closest<HTMLElement>(".picker-option");
  // Pressing in the list must not take the keyboard out of the search box.
  list.addEventListener("mousedown", (e) => e.preventDefault());
  list.addEventListener("mousemove", (e) => {
    const i = Number(optionAt(e)?.dataset.index ?? active);
    if (i !== active) activate(i, "none");
  });
  list.addEventListener("click", (e) => {
    const row = optionAt(e);
    if (row) pick(shown[Number(row.dataset.index)]);
  });
  document.addEventListener("pointerdown", (e) => {
    if (!pop.hidden && !root.contains(e.target as Node)) close(false);
  });
  root.addEventListener("focusout", (e) => {
    if (!pop.hidden && e.relatedTarget && !root.contains(e.relatedTarget as Node)) close(false);
  });

  set(value);
  return { set, tip: (text) => (field.dataset.tip = text) };
}
