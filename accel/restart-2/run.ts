import { mkdtemp, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
import { run, scenarios } from "./suite.ts";
const test = process.argv[2] === "--test";
const launch =
  process.argv[2] && !test
    ? (await import(pathToFileURL(resolve(process.argv[2])).href)).start
    : undefined;
const root = await mkdtemp(resolve(".rig-"));
try {
  const outcomes = await Promise.allSettled(
    ["example", ...(test ? scenarios : [])].map(async (broken) => {
      const failures = await run(root, broken, launch);
      assert.deepEqual(failures, broken === "example" ? [] : [broken]);
    }),
  );
  for (const o of outcomes)
    if (o.status === "rejected") {
      console.error(o.reason);
      process.exitCode = 1;
    }
  console.log(
    "Matrix",
    outcomes.filter((o) => o.status === "fulfilled").length,
    "/",
    outcomes.length,
    "peak runner KiB",
    process.resourceUsage().maxRSS,
  );
} finally {
  await rm(root, { recursive: true, force: true });
}
