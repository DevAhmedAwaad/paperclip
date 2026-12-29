import { fork } from "node:child_process";
import { once } from "node:events";
import { resolve } from "node:path";
import assert from "node:assert/strict";

export async function start(root: string, broken: string) {
  const child = fork(
    resolve("engine.ts"),
    [root, resolve(root, broken + ".db"), broken],
    { execArgv: [], silent: false },
  );
  const exited = once(child, "exit");
  const message = () =>
    once(child, "message", { signal: AbortSignal.timeout(30000) }).then(
      ([data]) => data,
    );
  async function stop() {
    if (child.exitCode === null && child.signalCode === null)
      child.kill("SIGKILL");
    await exited;
  }
  let info;
  try {
    info = await message();
  } catch (e) {
    await stop();
    throw e;
  }
  return {
    idle: info.rss,
    stop,
    exited,
    message,
    async mode(mode: string) {
      child.send(mode);
      const receipt = await message();
      assert.equal(receipt.mode, mode);
      return receipt;
    },
    async post(route: string, input: object) {
      const res = await fetch("http://127.0.0.1:" + info.port + "/" + route, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(input),
        redirect: "error",
        signal: AbortSignal.timeout(15000),
      });
      return { status: res.status, body: await res.json() };
    },
  };
}
