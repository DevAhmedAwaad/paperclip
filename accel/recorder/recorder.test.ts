import { record } from "./main.ts";
import { createServer } from "node:http";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
import test from "node:test";
import { chromium } from "playwright";

test("two directions, masked pixels, pointer, blocked host, repeatability and validation", async (t) => {
  let foreign = 0;
  const server = createServer((req, res) => {
    if (req.url === "/blocked") foreign++;
    res.setHeader("content-type", "text/html");
    res.end(
      readFileSync(req.url === "/ar" ? "ar.html" : "en.html", "utf8") +
        '<img src="http://localhost:' +
        server.address().port +
        '/blocked">',
    );
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  const dir = mkdtempSync(join(tmpdir(), "shots-"));
  t.after(() => {
    server.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const base = "http://127.0.0.1:" + server.address().port;
  const run = (steps: any[], lang = "ar") =>
    record(
      {
        startUrl: base + "/" + lang,
        allowedHosts: ["127.0.0.1"],
        mask: ["#private"],
        steps,
      },
      dir,
      async () => {},
      new AbortController().signal,
    );
  await assert.rejects(run(Array(41).fill({ do: "wait" })), /INVALID/);
  await assert.rejects(run([{ do: "wait", ms: 5001 }]), /INVALID/);
  await assert.rejects(run([{ do: "click", target: "#missing" }]), /TARGET/);
  const steps = [
    { do: "type", target: "#item", text: "A ١٢" },
    { do: "click", target: "#save", zoomTo: 2 },
    { do: "scroll", target: "#end" },
    { do: "wait", ms: 25 },
  ];
  const read = (n: string) => readFileSync(join(dir, n), "utf8");
  const checks = async () => {
    assert.deepEqual(await run(steps), ["BLOCKED localhost"]);
    return [read("SHA256SUMS"), read("recordings.json")];
  };
  const first = await checks();
  assert.deepEqual(await checks(), first);
  const browser = await chromium.launch({
    chromiumSandbox: process.env.TEST_DISABLE_SANDBOX !== "1",
    executablePath: process.env.CHROMIUM_PATH,
  });
  try {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 810 },
    });
    await page.setContent(readFileSync("ar.html", "utf8"));
    const b = await page.locator("#save").boundingBox(),
      data = JSON.parse(first[1]),
      p = data.cur[1];
    assert.ok(
      p.x > b.x && p.x < b.x + b.width && p.y > b.y && p.y < b.y + b.height,
    );
    for (const shot of data.shots) {
      const png = readFileSync(join(dir, shot.i + ".png"));
      assert.equal(png.readUInt32BE(16), 2880);
      assert.equal(png.readUInt32BE(20), 1620);
      assert.ok(
        await page.evaluate(
          async (src) => {
            const im = new Image();
            im.src = src;
            await im.decode();
            const c = document.createElement("canvas");
            c.width = im.width;
            c.height = im.height;
            const ctx = c.getContext("2d");
            ctx.drawImage(im, 0, 0);
            const a = ctx.getImageData(0, 0, c.width, c.height).data;
            for (let i = 0; i < a.length; i += 4)
              if (a[i] === 255 && a[i + 1] === 0 && a[i + 2] === 255)
                return false;
            return true;
          },
          "data:image/png;base64," + png.toString("base64"),
        ),
      );
    }
  } finally {
    await browser.close();
  }
  await run(steps, "en");
  assert.equal(foreign, 0);
});

test("session stays on origin, redirected requests check stop and limits", async (t) => {
  let stop = false,
    mode = "session";
  const seen: any[] = [];
  const server = createServer((req, res) => {
    seen.push([req.url, req.headers.cookie, req.headers.authorization]);
    const redirect = (location: string) => {
      res.writeHead(302, { location });
      res.end();
    };
    if (req.url === "/start") {
      res.setHeader("Set-Cookie", "demo=only; Path=/; HttpOnly");
      return redirect("/home");
    }
    if (req.url === "/home") {
      res.setHeader("Content-Type", "text/html");
      return res.end(
        `<button id="next" onclick="fetch('/api',{headers:{Authorization:'Bearer mock'}})">Next</button>`,
      );
    }
    if (req.url === "/api") {
      if (mode === "stop") stop = true;
      return redirect("http://localhost:" + server.address().port + "/other");
    }
    if (req.url?.startsWith("/chain/")) {
      const n = Number(req.url.split("/").pop());
      if (n > 0) return redirect("/chain/" + (n - 1));
    }
    res.end("ok");
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  const dir = mkdtempSync(join(tmpdir(), "session-"));
  t.after(() => {
    server.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const run = (path = "/start", hosts = ["127.0.0.1", "localhost"]) =>
    record(
      {
        startUrl: "http://127.0.0.1:" + server.address().port + path,
        allowedHosts: hosts,
        steps:
          path === "/start"
            ? [
                { do: "click", target: "#next" },
                { do: "wait", ms: 300 },
              ]
            : [],
      },
      dir,
      async () => {
        if (stop) throw Error("stopped");
      },
      new AbortController().signal,
    );
  await run();
  assert.deepEqual(
    seen.find((r) => r[0] === "/home"),
    ["/home", "demo=only", undefined],
  );
  assert.deepEqual(
    seen.find((r) => r[0] === "/api"),
    ["/api", "demo=only", "Bearer mock"],
  );
  assert.deepEqual(
    seen.find((r) => r[0] === "/other"),
    ["/other", undefined, undefined],
  );
  seen.length = 0;
  assert.deepEqual(await run("/start", ["127.0.0.1"]), ["BLOCKED localhost"]);
  assert.equal(seen[0][1], undefined);
  assert.ok(!seen.some((r) => r[0] === "/other"));
  await run("/chain/5");
  seen.length = 0;
  await assert.rejects(run("/chain/6"));
  assert.ok(!seen.some((r) => r[0] === "/chain/0"));
  mode = "stop";
  await assert.rejects(run(), /stopped/);
  assert.ok(!seen.some((r) => r[0] === "/other"));
});
