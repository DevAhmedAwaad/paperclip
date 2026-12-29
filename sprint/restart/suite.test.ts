import test from "node:test";
import assert from "node:assert/strict";
import { scenarios, run, example } from "./suite.ts";
import { request } from "./engine.ts";
import { memory } from "./storage.ts";
for (const scenario of scenarios) test(scenario, () => run(scenario));
test("faulty engine fails PV2 for duplicate charge", async () => {
  await assert.rejects(
    run("PV2 lost paid response", [...example, "--faulty"]),
    /PV2 lost paid response paid count/,
  );
});
test("missing consent fails closed and denial replays", async () => {
  const db = memory();
  const b = { taskId: "t", employeeKey: "e", requestId: "r", goal: "g" };
  assert.deepEqual(await request(db, "/start", b), [403, { error: "STOPPED" }]);
  assert.deepEqual(await request(db, "/start", { ...b, control: "RUNNING" }), [
    403,
    { error: "STOPPED" },
  ]);
});
