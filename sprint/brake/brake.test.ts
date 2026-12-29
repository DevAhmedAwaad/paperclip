import { test } from "node:test";
import assert from "node:assert/strict";
import { fixture, limits, usage } from "./fixture.ts";

test("pause across tasks, allow people, reject parallel probes, reopen after failed probe, release in steps", async t => {
  const { start, report, advance, call } = await fixture(t);
  for (let i = 0; i < 12; i++) {
    const result = await report((await start()).runId, i < 2 ? "succeeded" : "failed");
    assert.equal(result.state, i === 11 ? "open" : "closed");
  }
  const pause = await start({ taskId: "other" });
  assert.equal(pause.allowed, false);
  assert.match(pause.summary, /10 of 12/);
  assert.equal((await start({ origin: "person", limits: undefined })).allowed, true);
  advance(120_000);
  const trial = await start({ taskId: "other" });
  assert.equal(trial.allowed, true);
  assert.equal((await start({ taskId: "another" })).allowed, false);
  assert.equal((await report(trial.runId, "failed", { taskId: "other" })).state, "open");
  assert.equal((await start({ taskId: "other" })).allowed, false);
  advance(60_000);
  assert.equal((await report((await start({ taskId: "other" })).runId, "succeeded", { taskId: "other" })).state, "half_open");
  for (const rate of [2, 4, 8, 16, 32, 64]) {
    const attempts = await Promise.all(Array.from({ length: rate+1 }, (_, n) => start({ taskId: `${rate}-${n}` })));
    assert.equal(attempts.filter(a => a.allowed).length, rate);
    advance(60_000);
  }
  assert.equal((await call("state")).state, "closed");
});

test("a streak of provider refusals opens early", async t => {
  const { start, report } = await fixture(t);
  for (let i=0; i<5; i++) await report((await start()).runId, "provider_refused");
  assert.match((await start()).summary, /sandbox/);
});

test("missing control stops even person starts, reports still reconcile during a stop", async t => {
  const { start, call, report } = await fixture(t);
  for (const control of [undefined, "maybe", "STOPPED"]) {
    assert.equal((await start({ control, origin: "person" })).allowed, false);
  }
  await call("start", { limits: undefined }, 400);
  await call("start", { employeeKey: "" }, 400);
  const { runId } = await start();
  await call("report", { runId, status: "failed", usage: { ...usage, microUsd: 0.5 } }, 400);
  await call("report", { runId, status: "failed", usage, employeeKey: "another" }, 409);
  assert.equal((await report(runId, "failed", { control: "STOPPED" })).counts.microUsd, 41);
});

test("same-ID concurrent reports and starts act once", async t => {
  const { call, start, report } = await fixture(t);
  const starts = await Promise.all([1,2].map(() => start({ requestId: "start" })));
  assert.deepEqual(starts[0], starts[1]);
  assert.equal((await start()).allowed, false);
  const results = await Promise.all([1,2].map(() => report("start", "succeeded", { requestId: "report" })));
  assert.deepEqual(results[0], results[1]);
  await call("report", { runId: "start", status: "succeeded", usage }, 409);
  assert.equal((await call("state")).counts.microUsd, 41);
});

for (const [key, cap] of Object.entries({ runs: 1, restarts: 1, ...usage })) {
  test(`${key} stops task until personal start`, async t => {
    const { start, report, advance } = await fixture(t);
    const run = await start({ origin: "restart", limits: { ...limits, [key]: cap } });
    assert.equal(run.allowed, true);
    assert.equal((await report(run.runId)).stoppedBy, key);
    advance(25 * 3600_000);
    const denied = await start({ employeeKey: "other" });
    assert.equal(denied.allowed, false);
    assert.match(denied.summary, new RegExp(key));
    const person = await start({ origin: "person" });
    assert.equal(person.allowed, true);
    assert.equal((await report(person.runId)).counts.runs, 0);
    assert.equal((await start()).allowed, true);
  });
}

test("postponing a report until after a personal review cannot corrupt the new counters", async t => {
  const { start, report } = await fixture(t);
  const first = await start();
  const person = await start({ origin: "person" });
  await report(person.runId);
  const second = await start();
  const late = await report(first.runId);
  assert.equal(late.counts.microUsd, 0);
  assert.equal(late.counts.runs, 1);
  assert.equal((await report(second.runId)).counts.microUsd, 41);
});

test("the service rejects negative charges, unsafe integers and incomplete reports", async t => {
  const { call, start, report } = await fixture(t);
  const { runId } = await start();
  for (const microUsd of [-2, Number.MAX_SAFE_INTEGER + 1, undefined]) {
    const response = await call("report", { runId, status: "failed", usage: { ...usage, microUsd } }, 400);
    assert.equal(response.control, "STOPPED");
  }
  assert.equal((await report(runId)).counts.microUsd, 41);
});

test("unconfirmed storage never authorizes a start", async t => {
  const { service } = await import("./server.ts");
  const { client } = await import("./fixture.ts");
  const server = service({
    async transact() { throw new Error("lost storage"); },
    async close() {},
  }).listen(0, "127.0.0.1");
  t.after(() => { server.close(); });
  await new Promise<void>(resolve => server.once("listening", resolve));
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const reply = await client(address.port)("start", {}, 503);
  assert.equal(reply.allowed, false);
  assert.equal(reply.control, "STOPPED");
});
