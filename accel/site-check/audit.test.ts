import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { audit } from "./main.ts";
import { gate } from "./gate.ts";
import { setTimeout as wait } from "node:timers/promises";

// Arabic needs a native reader.
function fixture(lang: string, broken: boolean) {
  const title = lang === "ar" ? "المنتجات ١٢٣، A" : "Products 123";
  const other = lang === "ar" ? "en" : "ar";
  return broken
    ? `<!doctype html><html lang="xx"><body><h3></h3><p>${title}</p><img src="/missing"><a href="/missing"></a></body></html>`
    : `<!doctype html><html lang="${lang}" dir="${lang === "ar" ? "rtl" : "ltr"}"><meta charset="utf-8"><title>${title}</title>
 <meta name="description" content="${title}"><meta name="viewport" content="width=device-width">
 <link rel="canonical" href="/${lang}"><link rel="alternate" hreflang="${other}" href="/${other}">
 <main><h1>${title}</h1><a href="/${other}">${other}</a></main></html>`;
}
test("visitor gate, robots, stop, 26 faults, clean pages and repeat runs", async (t) => {
  let hits = 0;
  const server = createServer((req, res) => {
    if (req.url === "/robots.txt")
      return res.end("User-agent: *\nDisallow: /private");
    if (req.url === "/redirect") {
      res.writeHead(302, {
        Location: "http://localhost:" + server.address().port + "/foreign",
      });
      return res.end();
    }
    if (req.url === "/missing") {
      res.statusCode = 404;
      return res.end();
    }
    hits++;
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.end(fixture(req.url.slice(-2), req.url.includes("bad")));
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  const dir = mkdtempSync(join(tmpdir(), "audit-"));
  t.after(() => {
    server.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const base = "http://127.0.0.1:" + server.address().port,
    hosts = ["127.0.0.1"];
  const check = async () => {},
    signal = new AbortController().signal;
  delete process.env.TEST_LOOPBACK;
  await assert.rejects(gate(hosts, check, signal).request(base));
  process.env.TEST_LOOPBACK = "1";
  const g = gate(hosts, check, signal);
  for (const p of ["/private", "/redirect"])
    await assert.rejects(g.request(base + p));
  await assert.rejects(g.request(base, "POST"));
  const run = (prefix: string, maxPages = 2) =>
    audit(
      {
        pages: ["en", "ar"].map((l) => base + prefix + l),
        maxPages,
        allowedHosts: hosts,
        delayMs: 50,
      },
      dir,
      check,
      signal,
    );
  await assert.rejects(run("/", 1), /INVALID/);
  let stop = false;
  const slow = gate(
    hosts,
    async () => {
      await wait(50);
      if (stop) throw Error("stop");
    },
    signal,
  );
  setTimeout(() => (stop = true), 10);
  await assert.rejects(slow.request(base));
  assert.equal(hits, 0);
  const read = () => JSON.parse(readFileSync(join(dir, "report.json"), "utf8"));
  await run("/bad");
  const a = read();
  console.log(
    "First run",
    a.pages.map((p) => p.speed),
  );
  for (const p of a.pages) {
    const rules = a.findings.filter((f) => f.page === p.url).map((f) => f.rule);
    for (const rule of [
      "title",
      "description",
      "viewport",
      "canonical",
      "language",
      "direction",
      "counterpart",
      "h1",
      "heading-gap",
      "empty-heading",
      "action",
      "alt",
      "broken-link",
    ])
      assert.ok(rules.includes(rule), rule);
    assert.ok(rules.some((r) => r.startsWith("axe-")));
    assert.ok(p.speed.firstPaintMs > 0);
  }
  await run("/bad");
  const b = read();
  console.log(
    "Second run",
    b.pages.map((p) => p.speed),
  );
  assert.deepEqual(a.findings, b.findings);
  await run("/");
  const clean = read();
  assert.deepEqual(clean.findings, []);
  assert.match(clean.pages[1].text, /١٢٣/);
  assert.ok(readFileSync(join(dir, "1-phone.png")).length > 100);
});
