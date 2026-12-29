import { once } from "node:events";
import type { TestContext } from "node:test";
import type { AddressInfo } from "node:net";
import { randomUUID } from "node:crypto";
import { service } from "./server.ts";
import { memory } from "./store.ts";

export const limits = { runs: 100, restarts: 100, steps: 200, tokens: 100_000_000, microUsd: 1_000_000 };
export const usage = { steps: 1, tokens: 20, microUsd: 41 };
export function client(port: number) {
  return async (route: string, args: object = {}, code = 200) => {
    const res = await fetch(`http://127.0.0.1:${port}/${route}`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ taskId: "task", employeeKey: "employee", requestId: randomUUID(), control: "RUNNING",
        ...(route === "start" ? { origin: "automatic", limits } : {}), ...args }),
    });
    const result = await res.json();
    if (res.status !== code) throw Error(`${route} ${res.status} ${JSON.stringify(result)}`);
    return result;
  };
}

export async function fixture(t: TestContext) {
  let now = Date.now();
  const server = service(memory(() => now)).listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => { server.close(); });
  const call = client((server.address() as AddressInfo).port);
  const start = (args = {}) => call("start", args);
  const report = (runId: string, status = "succeeded", args = {}) => call("report", { runId, usage, status, ...args });
  return { call, start, report, advance: (ms: number) => { now += ms; } };
}
