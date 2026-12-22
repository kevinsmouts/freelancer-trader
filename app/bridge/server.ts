import { createReadStream, statSync } from "node:fs";
import { createServer, type Server, type ServerResponse } from "node:http";
import { extname, join, normalize, sep } from "node:path";
import type { LiveState } from "../src/live-state.ts";

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml",
};

/**
 * Serves the built app and, at /api/live, a stream with the state of the game: the current one at
 * once, then each change. Read only. Without CORS headers, other websites can't read it.
 */
export function bridgeServer(appFolder: string): { server: Server; publish: (state: LiveState) => void } {
  const listeners = new Set<ServerResponse>();
  let current = JSON.stringify({ status: "closed" } satisfies LiveState);

  const server = createServer((req, res) => {
    if (req.method !== "GET" && req.method !== "HEAD") return void res.writeHead(405).end();
    let path: string;
    try {
      path = decodeURIComponent(new URL(req.url ?? "/", "http://bridge").pathname);
    } catch {
      return void res.writeHead(400).end();
    }
    if (path === "/api/live") {
      res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store" });
      if (req.method === "HEAD") return void res.end();
      res.write(`data: ${current}\n\n`);
      listeners.add(res);
      res.on("close", () => listeners.delete(res));
      return;
    }
    const file = normalize(join(appFolder, path.endsWith("/") ? `${path}index.html` : path));
    const isFile = !path.includes("\0") && file.startsWith(appFolder + sep) && statSync(file, { throwIfNoEntry: false })?.isFile();
    if (!isFile) return void res.writeHead(404, { "content-type": "text/plain" }).end("Not found");
    // The build gives files in assets/ a new name whenever they change; the rest must be asked for again.
    const cache = path.startsWith("/assets/") ? "max-age=31536000, immutable" : "no-cache";
    res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream", "cache-control": cache });
    if (req.method === "HEAD") return void res.end();
    createReadStream(file).on("error", () => res.destroy()).pipe(res);
  });

  // A comment now and then keeps the connection open, and finds the ones that are gone.
  setInterval(() => listeners.forEach((res) => res.write(":\n\n")), 20_000).unref();

  return {
    server,
    publish(state) {
      const next = JSON.stringify(state);
      if (next === current) return;
      current = next;
      for (const res of listeners) res.write(`data: ${current}\n\n`);
    },
  };
}
