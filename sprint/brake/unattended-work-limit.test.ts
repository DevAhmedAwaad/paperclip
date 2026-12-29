// MIT, Copyright (c) 2025 Paperclip AI
// From server/src/__tests__/unattended-work-limit.test.ts @ ca47d5d2a1ac8631213c05156a1d066b5cb3b603

import assert from "node:assert/strict";
import { it, describe } from "node:test";
import { windowLimit, UNATTENDED_WORK_LIMITS, type History } from "./unattended-work-limit.ts";

const MINUTE = 60_000, HOUR = 60 * MINUTE;
const { restarts, runs, restartTokens } = UNATTENDED_WORK_LIMITS;

// Run the source decisions against the local replacement for the SQL projection.
function expect(value: unknown) {
  return {
    toBeNull: () => assert.equal(value, null),
    toMatchObject: (subset: object) => assert.partialDeepStrictEqual(value, subset),
  };
}

describe("unattended work limit", () => {
  async function fixture() {
    const history: History[] = [];
    const now = Date.now();
    async function past(count: number, options: { wakeReason?: string; everyMs?: number; tokens?: number; cached?: number } = {}) {
      for (let index = 0; index < count; index++) {
        history.push({ at: now - MINUTE - index * (options.everyMs ?? 10 * MINUTE),
          restart: !options.wakeReason, tokens: (options.tokens ?? 0) + (options.cached ?? 0) * UNATTENDED_WORK_LIMITS.cachedTokenWeight });
      }
    }
    async function decide(wakeReason = "issue_continuation_needed") {
      return windowLimit(history, now, wakeReason !== "issue_monitor_due");
    }
    return { past, decide };
  }

  it("allows retries below the limits", async () => {
    const f = await fixture();
    await f.past(restarts.short - 1);
    expect(await f.decide()).toBeNull();
    await f.past(1, { everyMs: 0 });
    expect(await f.decide()).toMatchObject({ limit: "restarts", windowHours: 6, runs: restarts.short });
  });

  it("stops a slow loop by its runs per day", async () => {
    const f = await fixture();
    await f.past(restarts.long - 1, { everyMs: 55 * MINUTE });
    expect(await f.decide()).toBeNull();
    await f.past(1);
    expect(await f.decide()).toMatchObject({ limit: "restarts", windowHours: 24 });
  });

  it("stops expensive restarts sooner, and weighs cached input at a tenth", async () => {
    const expensive = await fixture();
    await expensive.past(restartTokens.minRestarts, { tokens: restartTokens.short / restartTokens.minRestarts });
    expect(await expensive.decide()).toMatchObject({ limit: "restart_tokens", runs: restartTokens.minRestarts });
    const few = await fixture();
    await few.past(restartTokens.minRestarts - 1, { tokens: restartTokens.short });
    expect(await few.decide()).toBeNull();
    const cached = await fixture();
    await cached.past(restartTokens.minRestarts, { cached: restartTokens.short * 10 / restartTokens.minRestarts });
    expect(await cached.decide()).toMatchObject({ limit: "restart_tokens", tokens: restartTokens.short });
    const cheap = await fixture();
    await cheap.past(restartTokens.minRestarts, { cached: restartTokens.short / restartTokens.minRestarts });
    expect(await cheap.decide()).toBeNull();
  });

  it("gives work that agents chose for themselves the higher limit", async () => {
    const f = await fixture();
    await f.past(runs.short - 1, { wakeReason: "issue_monitor_due", everyMs: 5 * MINUTE });
    expect(await f.decide("issue_monitor_due")).toBeNull();
    await f.past(1, { wakeReason: "issue_commented" });
    expect(await f.decide("issue_monitor_due")).toMatchObject({ limit: "runs", windowHours: 6 });
  });

});
