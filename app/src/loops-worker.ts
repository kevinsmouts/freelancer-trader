import { findLoops, type LoopGroup, type LoopQuery } from "./loops";
import type { Universe } from "./types";

/** Searches loops off the page's own thread. The first message is the game data, the rest are queries. */
export type LoopRequest = { universe: Universe } | { query: LoopQuery };
export type LoopReply = { groups: LoopGroup[] };

let universe: Universe | undefined;
self.onmessage = (e: MessageEvent<LoopRequest>) => {
  if ("universe" in e.data) universe = e.data.universe;
  else self.postMessage({ groups: universe ? findLoops(universe, e.data.query) : [] } satisfies LoopReply);
};
