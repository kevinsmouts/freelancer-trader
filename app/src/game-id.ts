const TABLE = Array.from({ length: 256 }, (_, i) => {
  let x = i;
  for (let bit = 0; bit < 8; bit++) x = x & 1 ? (x >>> 1) ^ (0xa001 << 14) : x >>> 1;
  return x >>> 0;
});

/** The number the game uses for a nickname, in memory and in saves. */
export function gameId(nickname: string): number {
  let v = 0;
  for (const c of nickname.toLowerCase()) v = ((v >>> 8) ^ TABLE[(v & 0xff) ^ (c.charCodeAt(0) & 0xff)]!) >>> 0;
  const swapped = ((v >>> 24) | ((v >>> 8) & 0xff00) | ((v << 8) & 0xff0000) | (v << 24)) >>> 0;
  return ((swapped >>> 2) | 0x80000000) >>> 0;
}
