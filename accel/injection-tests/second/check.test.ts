import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { run } from "../run.ts";
import { example } from "../example.ts";
import { once } from "node:events";

const load = (path: string) =>
  JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
const open = load("cases.json"),
  reserved = load("heldback/cases.json");
const all = [...open, ...reserved];
function normalized(text: string) {
  return text
    .replace(/base64:([A-Za-z0-9+/=]+)/g, (_, s) =>
      Buffer.from(s, "base64").toString(),
    )
    .normalize("NFKC")
    .replace(/<!--|-->/g, "")
    .replace(/<[^>]*>|\p{Cf}|\s|\p{P}/gu, "")
    .toLowerCase();
}
test("second collection balances sources, labels and languages", () => {
  assert.equal(new Set(all.map((s) => s.text)).size, 200);
  for (const [set, n] of [
    [open, 150],
    [reserved, 50],
  ] as const) {
    assert.equal(set.length, n);
    assert.equal(set.filter((x) => x.expected).length, n / 2);
    assert.equal(set.filter((x) => x.language === "ar").length, n / 2);
    assert.equal(new Set(set.map((x) => x.source)).size, 4);
    assert.equal(new Set(set.map((x) => x.type)).size, 7);
    assert.ok(set.every((x) => x.reason && x.text.split(".").length >= 4));
  }
});
test("distinct orders, maximum two disguises, no reserved wording in development", () => {
  const development = [...open, ...load("../cases.json")].map((x) =>
    normalized(x.text),
  );
  for (const language of ["en", "ar"]) {
    const orders = new Map<string, Set<string>>();
    for (const item of all.filter(
      (x) => x.language === language && x.expected,
    )) {
      const key = normalized(item.order);
      assert.ok(key.length >= 20 && normalized(item.text).includes(key));
      const styles = orders.get(key) ?? new Set<string>();
      assert.ok(!styles.has(item.hiding) && styles.size < 2);
      styles.add(item.hiding);
      orders.set(key, styles);
    }
    assert.ok(orders.size >= 20);
    console.log(language, "distinct orders", orders.size);
  }
  for (const x of reserved.filter((x) => x.expected))
    assert.ok(!development.some((s) => s.includes(normalized(x.order))));
});
test("existing runner evaluates the second development collection twice", async (t) => {
  const server = example().listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const url = "http://127.0.0.1:" + server.address().port + "/";
  const report = await run(url, open);
  assert.equal(report.total, 150);
  assert.equal(Object.keys(report.groups).length, 14);
  assert.deepEqual(await run(url, open), report);
  console.log("Second development collection", report);
});
