// Adapted from tests/restart-chaos/{supervisor.ts,SCENARIOS.md,README.md} @ ca47d5d2a1ac8631213c05156a1d066b5cb3b603
import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";
import assert from "node:assert/strict";
import {
  planRestartSteps,
  runRepeatedRestarts,
  type RestartStep,
} from "./repeated-restarts.ts";

export const scenarios = [
  "B1 queued",
  "PV2 lost paid response",
  "PV3 duplicate result",
  "G1 pending approval",
  "Q3 answered",
  "C1 result",
  "W2 after success",
  "S1 stop in flight",
  "H1 budget stop",
  "RR3 crash loop",
] as const;
type Case = (typeof scenarios)[number];
export const example = [
  process.execPath,
  resolve(import.meta.dirname, "engine.ts"),
];

export async function run(name: Case, command = example) {
  const dir = await mkdtemp(resolve(import.meta.dirname, ".restart-"));
  const probe = createServer().listen(0, "127.0.0.1");
  await once(probe, "listening");
  const addr = probe.address();
  if (!addr || typeof addr === "string") throw Error();
  const port = addr.port;
  await new Promise<void>((done) => probe.close(() => done()));
  const url = "http://127.0.0.1:" + port;
  let current: ChildProcess | undefined;
  const start = async () => {
    const child = spawn(command[0], command.slice(1), {
      stdio: ["ignore", "ignore", "inherit"],
      env: {
        ...process.env,
        PORT: String(port),
        RESTART_FILE: resolve(dir, "test.db"),
      },
    });
    current = child;
    await once(child, "spawn");
    return child;
  };
  const exitStatus = (p: ChildProcess) =>
    p.exitCode === null && p.signalCode === null
      ? null
      : { code: p.exitCode, signal: p.signalCode };
  async function waitHealthy(p: ChildProcess) {
    const until = Date.now() + 10000;
    while (Date.now() < until && !exitStatus(p)) {
      try {
        const r = await fetch(url + "/health", {
          signal: AbortSignal.timeout(500),
          redirect: "error",
        });
        if (r.ok && (await r.json()).ok === true) return Date.now();
      } catch {}
      await sleep(30);
    }
    throw Error("engine startup failed");
  }
  async function stop(p: ChildProcess, signal: "SIGKILL" | "SIGTERM") {
    if (exitStatus(p) || !p.pid) return;
    const ended = once(p, "exit");
    p.kill(signal);
    await ended;
  }
  const ids = {
    taskId: crypto.randomUUID(),
    employeeKey: "demo",
    control: "RUNNING",
  };
  const call = async (
    path: string,
    extra: object = {},
    status = 200,
    requestId: string = crypto.randomUUID(),
  ) => {
    const r = await fetch(url + "/" + path, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...ids, requestId, ...extra }),
      signal: AbortSignal.timeout(5000),
      redirect: "error",
    });
    assert.equal(r.status, status, name + " /" + path);
    return r.json();
  };
  const goal = "draft " + ids.taskId;
  const answer = { result: "saved " + ids.taskId };
  const pay = () => call("pay", {}, 200, ids.taskId + "-paid-1");
  const approve = () => call("approve", { approved: true });
  const act = () => call("act", {}, 200, ids.taskId + "-once");
  const paid = [{ requestId: ids.taskId + "-paid-1", microUsd: 100 }];
  async function check(phase: string, withResult = false, charged = true) {
    const ledger = await call("paid");
    assert.equal(ledger.paid.length, charged ? 1 : 0, name + " paid count");
    assert.deepEqual(ledger.paid, charged ? paid : []);
    assert.deepEqual(
      await call("state"),
      {
        goal,
        phase,
        paid: ledger.paid,
        actions: phase === "done" ? [ids.taskId + "-once"] : [],
        ...(withResult ? answer : {}),
      },
      name,
    );
  }
  async function crash(loop = false) {
    const steps: RestartStep[] = [{ signal: "SIGKILL", gapMs: 0 }];
    if (loop) steps.push(...planRestartSteps("RR3", (min) => min, [0, 0]));
    const record = { kind: "RR3" as const, planned: steps, restarts: [] };
    await runRepeatedRestarts({
      server: current!,
      steps,
      record,
      healthyAt: Date.now(),
      hooks: {
        now: Date.now,
        sleep,
        cancelled: () => false,
        pidOf: (p) => p.pid ?? null,
        exitStatus,
        readPhase: async () => "ready",
        start,
        stop,
        waitHealthy,
      },
    });
    assert.equal(record.restarts.length, loop ? 3 : 1);
  }
  try {
    await waitHealthy(await start());
    const initial = await call("start", { goal }, 200, ids.taskId + "-begin");
    if (name === "B1 queued") {
      await crash();
      assert.deepEqual(
        await call("start", { goal }, 200, ids.taskId + "-begin"),
        initial,
      );
      await check("queued", false, false);
    }
    if (name === "H1 budget stop") {
      await call("pay", { control: "STOPPED" }, 403);
      await call("stop", { control: "STOPPED" });
      await crash();
      await call("pay", {}, 403);
      return await check("stopped", false, false);
    }
    const first = await pay();
    await check("waiting");
    if (name === "PV2 lost paid response" || name === "RR3 crash loop") {
      await crash(name === "RR3 crash loop");
      assert.deepEqual(await pay(), first);
      await check("waiting");
    }
    if (name === "S1 stop in flight") {
      await call("stop", { control: "STOPPED" });
      await crash();
      await call("result", answer, 403);
      await call("act", {}, 403);
      return await check("stopped");
    }
    const saved = await call("result", answer, 200, ids.taskId + "-saved");
    if (name === "PV3 duplicate result") {
      await crash();
      assert.deepEqual(
        await call("result", answer, 200, ids.taskId + "-saved"),
        saved,
      );
      await call("result", answer, 409);
    }
    if (name === "C1 result" || name === "G1 pending approval") await crash();
    await check("review", true);
    if (name === "G1 pending approval") await call("act", {}, 409);
    await approve();
    if (name === "Q3 answered") {
      await crash();
      await check("approved", true);
    }
    const done = await act();
    if (name === "W2 after success") {
      await crash();
      assert.deepEqual(await act(), done);
      await call("act", {}, 409);
      await call("start", { goal }, 409);
    }
    await check("done", true);
  } finally {
    if (current) await stop(current, "SIGKILL");
    await rm(dir, { recursive: true, force: true });
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  for (const scenario of scenarios) {
    try {
      await run(
        scenario,
        process.argv.length > 2 ? process.argv.slice(2) : example,
      );
      console.log("PASS", scenario);
    } catch (e) {
      console.error("FAIL", scenario, e);
      process.exitCode = 1;
    }
  }
}
