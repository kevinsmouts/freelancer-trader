import type { LoopGroup, LoopQuery } from "./loops";
import type { LoopReply, LoopRequest } from "./loops-worker";
import type { Universe } from "./types";

/**
 * Runs loop searches in a worker, one at a time. When several are asked for during a search, only
 * the latest runs next, and only the answer to the latest question is given.
 */
export function loopSearch(universe: Universe, onFound: (groups: LoopGroup[]) => void, onError: () => void): (query: LoopQuery) => void {
  const worker = new Worker(new URL("./loops-worker.ts", import.meta.url), { type: "module" });
  const send = (message: LoopRequest) => worker.postMessage(message);
  // The map and the trade lanes on it aren't needed to plan.
  send({ universe: { ...universe, map: undefined } });
  let busy = false;
  let waiting: LoopQuery | undefined;
  const next = () => {
    if (busy || !waiting) return;
    busy = true;
    send({ query: waiting });
    waiting = undefined;
  };
  worker.onmessage = (e: MessageEvent<LoopReply>) => {
    busy = false;
    if (!waiting) onFound(e.data.groups);
    next();
  };
  worker.onerror = () => {
    busy = false;
    onError();
    next();
  };
  return (query) => {
    waiting = query;
    next();
  };
}
