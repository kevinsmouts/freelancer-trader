export interface TileLayout {
  columns: number;
  /** Width of a tile; its height is the same plus the caption. */
  size: number;
}

/**
 * The number of columns that makes `count` square tiles, each under a caption, as large as they can
 * be while all fitting in the space. If that would make them smaller than `min`, they get at least
 * that size and the space scrolls instead.
 */
export function bestTiles(count: number, width: number, height: number, options: { gap: number; caption: number; min: number }): TileLayout {
  const { gap, caption, min } = options;
  const across = (columns: number) => (width - gap * (columns - 1)) / columns;
  let best: TileLayout = { columns: 1, size: 0 };
  for (let columns = 1; columns <= count; columns++) {
    const rows = Math.ceil(count / columns);
    const size = Math.floor(Math.min(across(columns), (height - gap * (rows - 1)) / rows - caption));
    // On a tie the fewer columns win: 3 + 2 rather than 4 + 1.
    if (size > best.size) best = { columns, size };
  }
  if (best.size >= min) return best;
  const columns = Math.max(1, Math.min(count, Math.floor((width + gap) / (min + gap))));
  return { columns, size: Math.floor(across(columns)) };
}
