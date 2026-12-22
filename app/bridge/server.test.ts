import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { request, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { bridgeServer } from "./server";

let folder: string;
let server: Server;
let publish: ReturnType<typeof bridgeServer>["publish"];
let port: number;
beforeEach(async () => {
  folder = mkdtempSync(join(tmpdir(), "bridge-"));
  mkdirSync(join(folder, "app"));
  writeFileSync(join(folder, "app/index.html"), "the app");
  writeFileSync(join(folder, "secret.txt"), "secret");
  ({ server, publish } = bridgeServer(join(folder, "app")));
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  port = (server.address() as AddressInfo).port;
});
afterEach(() => {
  server.closeAllConnections();
  server.close();
  rmSync(folder, { recursive: true });
});

/** Sends the path as it is; fetch would tidy up the "..". */
const status = (path: string, method = "GET") =>
  new Promise<number>((done, fail) => {
    request({ port, host: "127.0.0.1", path, method }, (res) => {
      res.resume();
      done(res.statusCode!);
    }).on("error", fail).end();
  });

it("serves the app and nothing outside its folder", async () => {
  expect(await (await fetch(`http://127.0.0.1:${port}/`)).text()).toBe("the app");
  for (const path of ["/../secret.txt", "/%2e%2e/secret.txt", "/..%2fsecret.txt", "/missing", "/%00"]) expect(await status(path)).toBe(404);
  expect(await status("/%zz")).toBe(400);
  expect(await status("/", "POST")).toBe(405);
});

it("streams the current state, then only changes", async () => {
  publish({ status: "idle" });
  const reader = (await fetch(`http://127.0.0.1:${port}/api/live`)).body!.getReader();
  const next = async () => new TextDecoder().decode((await reader.read()).value);
  expect(await next()).toBe('data: {"status":"idle"}\n\n');
  publish({ status: "idle" });
  publish({ status: "closed" });
  expect(await next()).toBe('data: {"status":"closed"}\n\n');
});
