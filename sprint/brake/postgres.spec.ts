import { fork } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { test } from "node:test";
import assert from "node:assert/strict";
import { client, usage } from "./fixture.ts";

test("PostgreSQL preserves holds, counters, receipts and active runs across SIGKILL", { timeout: 20000 }, async t => {
  assert.ok(process.env.DATABASE_URL, "Provide a test DATABASE_URL");
  const COMPANY_ID = randomUUID();
  async function boot() {
    const child = fork("./server.ts", { env: { ...process.env, COMPANY_ID, PORT: "0" } });
    t.after(() => { child.kill(); });
    const [address] = await Promise.race([
      once(child, "message"),
      once(child, "exit").then(() => { throw Error("child exited before readiness"); }),
    ]);
    assert.deepEqual(await (await fetch(`http://127.0.0.1:${address.port}/health`)).json(), { ok: true });
    return { child, call: client(address.port) };
  }
  const first = await boot();
  const active = await first.call("start", { taskId: "ongoing" });
  for (let n = 0; n < 12; n++) {
    const { runId } = await first.call("start");
    await first.call("report", { runId, status: "failed", usage });
  }
  const prior = await first.call("state", { requestId: "read" });
  assert.equal(prior.state, "open");
  const exited = once(first.child, "exit");
  first.child.kill("SIGKILL");
  await exited;
  const second = await boot();
  assert.deepEqual(await second.call("state", { requestId: "read" }), prior);
  assert.deepEqual(await second.call("state"), prior);
  assert.equal((await second.call("start")).allowed, false);
  const third = await boot();
  const results = await Promise.all([second, third].map(server => server.call("report", {
    requestId: "done", taskId: "ongoing", runId: active.runId, usage, status: "succeeded",
  })));
  assert.deepEqual(results[0], results[1]);
  assert.equal(results[0].counts.microUsd, 41);
});
