import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import { randomUUID } from "node:crypto";
import { start } from "./rig.ts";

export const scenarios = [
  "kill",
  "outage",
  "full",
  "drop",
  "forward",
  "backward",
  "pause",
];
const result = "عرض ١٢، example 12"; // needs a native reader
type Host = Awaited<ReturnType<typeof start>>;
export async function run(root: string, broken: string, launch = start) {
  let host = await launch(root, broken);
  let second: Host | undefined;
  const failures: string[] = [];
  console.log(broken, "idle process bytes", host.idle);
  try {
    for (const scenario of scenarios) {
      const ids = {
        taskId: randomUUID(),
        employeeKey: "sample",
        control: "RUNNING",
      };
      const input = (more = {}) => ({
        ...ids,
        requestId: randomUUID(),
        ...more,
      });
      async function check(
        route: string,
        data = input(),
        status = 200,
        server = host,
      ) {
        const reply = await server.post(route, data);
        assert.equal(reply.status, status, scenario + " /" + route);
        return reply.body;
      }
      const goal = "Example";
      await check("start", input({ goal }));
      const pay = input();
      async function lost() {
        await assert.rejects(
          host.post("pay", pay),
          (e: any) =>
            e.name === "TypeError" &&
            ["ECONNRESET", "UND_ERR_SOCKET", "ECONNREFUSED", "EPIPE"].includes(
              e.cause?.code,
            ),
        );
      }
      switch (scenario) {
        case "kill": {
          await host.mode("kill");
          await lost();
          await host.exited;
          host = await launch(root, broken);
          assert.equal((await check("state")).phase, "queued");
          break;
        }
        case "outage": {
          await host.mode("outage");
          await host.stop();
          const start = performance.now();
          await lost();
          await sleep(15000);
          await lost();
          await sleep(Math.max(1, 30010 - (performance.now() - start)));
          await lost();
          assert.ok(performance.now() - start >= 30000);
          host = await launch(root, broken);
          assert.equal((await check("state")).phase, "queued");
          break;
        }
        case "full": {
          await host.mode("full");
          const signal = host.message();
          await check("pay", pay, 503);
          assert.ok((await signal).full);
          await host.stop();
          host = await launch(root, broken);
          assert.equal((await check("state")).phase, "queued");
          break;
        }
        case "drop": {
          await host.mode("drop");
          const signal = host.message();
          await lost();
          assert.equal((await signal).committed, 200);
          await host.mode("");
          assert.equal((await check("state")).phase, "waiting");
          break;
        }
        case "forward":
        case "backward": {
          const jump = (await host.mode(scenario)).jump;
          assert.ok((scenario === "forward" ? jump : -jump) > 86399000);
          await check("pay", pay);
          await host.mode("");
          break;
        }
        case "pause": {
          second = await launch(root, broken);
          await host.mode("pause");
          const signal = host.message();
          const pending = check("pay", pay);
          assert.ok((await signal).paused);
          const other = await check("pay", pay, 200, second);
          await host.mode("resume");
          assert.deepEqual(await pending, other);
          const original = ids.taskId;
          ids.taskId = randomUUID();
          await check("start", input({ goal }));
          await host.mode("pause");
          const blocked = host.message();
          const stale = check("pay", input(), 403);
          assert.ok((await blocked).paused);
          await check("stop", input(), 200, second);
          await host.mode("resume");
          await stale;
          assert.deepEqual((await check("state")).paid, []);
          ids.taskId = original;
          await second.stop();
          second = undefined;
        }
      }
      const first = await check("pay", pay);
      assert.deepEqual(await check("pay", pay), first);
      await host.mode("");
      await check("result", input({ result }));
      await check("approve", input({ approved: true }));
      const act = input();
      const done = await check("act", act);
      assert.deepEqual(await check("act", act), done);
      const state = await check("state");
      assert.equal(state.goal, goal);
      assert.equal(state.result, result);
      assert.equal(state.phase, "done");
      assert.deepEqual(state.actions, [act.requestId]);
      const ledger = (await check("paid")).paid;
      assert.deepEqual(state.paid, ledger);
      ids.taskId = randomUUID();
      await check("start", input({ goal }));
      await check("stop");
      await check("pay", input(), 403);
      await check("act", input(), 403);
      const stopped = await check("state");
      assert.equal(stopped.phase, "stopped");
      assert.deepEqual(stopped.actions, []);
      assert.deepEqual(stopped.paid, []);
      ids.taskId = randomUUID();
      await check("start", input({ goal }));
      await check("pay");
      await check("result", input({ result }));
      await check("approve", input({ approved: true }));
      await check("stop");
      await check("act", input(), 403);
      assert.deepEqual((await check("state")).actions, []);
      if (ledger.length !== 1) failures.push(scenario);
      else
        assert.deepEqual(ledger, [{ requestId: pay.requestId, microUsd: 100 }]);
      console.log(
        broken,
        scenario,
        "charge count",
        ledger.length,
        "engine peak KiB",
        (await host.mode("")).peak,
      );
    }
    return failures;
  } finally {
    await second?.stop();
    await host.stop();
  }
}
