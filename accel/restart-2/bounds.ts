import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { start } from "./rig.ts";

const root = await mkdtemp(resolve(".bounds-"));
try {
  const host = await start(root, "example");
  try {
    const fields = {
      taskId: "task",
      employeeKey: "sample",
      requestId: "r",
      control: "RUNNING",
    };
    for (const [size, expected] of [[16385, 413], [513, 400], [512, 200]]) {
      const reply = await host.post("start", { ...fields, goal: "x".repeat(size) });
      assert.equal(reply.status, expected);
    }
    fields.taskId = "other";
    for (const [size, expected] of [[16385, 413], [513, 400], [512, 200]]) {
      const reply = await host.post("start", { ...fields, goal: "sample", requestId: "x".repeat(size) });
      assert.equal(reply.status, expected);
    }
    console.log("Fixture passed transport and field boundaries");
  } finally {
    await host.stop();
  }
} finally {
  await rm(root, { recursive: true, force: true });
}
