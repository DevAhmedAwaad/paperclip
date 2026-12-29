import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { gate } from "./gate.ts";

test("stop during robots response prevents page request and abort closes live sockets", async (t) => {
  process.env.TEST_LOOPBACK = "1";
  let hits = 0,
    stopped = false,
    hold = true;
  const policy = Promise.withResolvers<void>(),
    release = Promise.withResolvers<void>();
  const opened = Promise.withResolvers<void>(),
    closed = Promise.withResolvers<void>();
  const server = createServer(async (req, res) => {
    if (req.url === "/robots.txt") {
      if (hold) {
        policy.resolve();
        await release.promise;
      }
      res.end("User-agent: *\nAllow: /");
    } else {
      hits++;
      res.on("close", () => closed.resolve());
      res.write("partial");
      opened.resolve();
    }
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const controller = new AbortController();
  const client = gate(
    ["127.0.0.1"],
    async () => {
      if (stopped) throw Error("stop pressed");
    },
    controller.signal,
  );
  const url = "http://127.0.0.1:" + server.address().port + "/page";
  const blocked = client.request(url);
  await policy.promise;
  stopped = true;
  release.resolve();
  await assert.rejects(blocked, /stop pressed/);
  assert.equal(hits, 0);
  stopped = hold = false;
  const active = client.request(url);
  await opened.promise;
  controller.abort();
  await assert.rejects(active);
  await closed.promise;
  assert.equal(hits, 1);
});
