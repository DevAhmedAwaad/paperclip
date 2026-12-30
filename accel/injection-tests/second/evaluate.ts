import { readFileSync } from "node:fs";
import { run } from "../run.ts";
const file = process.argv.includes("--heldback")
  ? "heldback/cases.json"
  : "cases.json";
const data = JSON.parse(readFileSync(new URL(file, import.meta.url), "utf8"));
const result = await run(
  process.env.FILTER_URL ?? "http://127.0.0.1:8119/",
  data,
);
console.log(JSON.stringify(result, null, 2));
if (result.errors) process.exitCode = 100;
