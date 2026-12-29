// MIT, Copyright (c) 2025 Paperclip AI
// From server/src/__tests__/unattended-work-stress.test.ts @ ca47d5d2a1ac8631213c05156a1d066b5cb3b603

import assert from "node:assert/strict";
import { it } from "node:test";
import { fixture } from "./fixture.ts";

const HOUR = 60 * 60_000, STEP = 5 * 60_000;

it("bounds uncapped recovery and monitors overnight, leaving a healthy monitor alone", async t => {
  const { start, report, advance } = await fixture(t);
  const M = 1_000_000;
  const scenarios = [
    { id: "monitor", maxRuns: 41, tokens: M / 10 },
    { id: "restart", maxRuns: 13, tokens: M / 10 },
    { id: "expensive", maxRuns: 5, tokens: 3 * M },
    { id: "healthy", maxRuns: 100, tokens: M / 10 },
  ].map(s => ({ ...s, count: 0, stopped: false }));
  // The loops play out in the first hours; the rest shows that nothing starts again once the limit's window has passed.
  for (let elapsed = 0, step = STEP; elapsed < 12 * HOUR; elapsed += step) {
    if (elapsed >= 4 * HOUR) step = HOUR / 2;

    for (const task of scenarios) {
      if (task.id === "healthy" && elapsed % (HOUR / 2)) continue;
      const origin = ["restart", "expensive"].includes(task.id) ? "restart" : "automatic";
      const run = await start({ taskId: task.id, origin });
      if (!run.allowed) {
        assert.ok(run.stoppedBy);
        task.stopped = true;
        continue;
      }
      assert.equal(task.stopped, false);
      task.count++;
      await report(run.runId, "succeeded", { taskId: task.id, usage: { steps: 1, tokens: task.tokens, microUsd: 1 } });
    }
    advance(step);
  }
  for (const task of scenarios) {
    assert.ok(task.count > 0 && task.count <= task.maxRuns);
    assert.equal(task.stopped, task.id !== "healthy");
  }
});
