/** Ties a number input to a value; anything that isn't a number from zero up is ignored. */
export function numberField(id: string, value: number, onInput: (n: number) => void): HTMLInputElement {
  const el = document.getElementById(id) as HTMLInputElement;
  el.value = String(value);
  el.addEventListener("input", () => {
    const n = Number(el.value);
    if (el.value.trim() !== "" && Number.isFinite(n) && n >= 0) onInput(n);
  });
  return el;
}
