import { chromium } from "playwright";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import { serve, Fail } from "./service.ts";
import { lookup } from "node:dns/promises";
import http from "node:http";
import https from "node:https";

const css = (s: any) =>
  typeof s === "string" && /^[.#]?[a-zA-Z_][a-zA-Z0-9_-]{0,99}$/.test(s);
export async function record(
  j: any,
  dir: string,
  check: () => Promise<void>,
  signal: AbortSignal,
) {
  const { startUrl, allowedHosts = [], mask = [], steps } = j;
  const invalid = new Fail(
    "INVALID Check URL, hosts, selectors and script limits.",
  );
  if (
    typeof startUrl !== "string" ||
    !Array.isArray(allowedHosts) ||
    allowedHosts.length > 16 ||
    !allowedHosts.every(
      (h) => typeof h === "string" && /^[a-z0-9.\-]+$/.test(h),
    ) ||
    !Array.isArray(mask) ||
    mask.length > 32 ||
    !mask.every(css) ||
    !Array.isArray(steps) ||
    steps.length > 40
  )
    throw invalid;
  const hosts = new Set(
    allowedHosts.length ? allowedHosts : ["127.0.0.1", "localhost", "[::1]"],
  );
  const allowed = (u: URL) =>
    ["http:", "https:"].includes(u.protocol) &&
    hosts.has(u.hostname) &&
    !u.username &&
    !u.password;
  if (!URL.canParse(startUrl) || !allowed(new URL(startUrl))) throw invalid;
  for (const s of steps) {
    if (
      !s ||
      !["type", "click", "scroll", "wait"].includes(s.do) ||
      Object.keys(s).some(
        (k) => !["do", "target", "text", "ms", "zoomTo"].includes(k),
      ) ||
      (s.do !== "wait" && !css(s.target)) ||
      (s.do === "type" &&
        (typeof s.text !== "string" || s.text.length > 2000)) ||
      (s.zoomTo != null &&
        (!Number.isFinite(s.zoomTo) || s.zoomTo < 1 || s.zoomTo > 4)) ||
      (s.ms != null && (!Number.isInteger(s.ms) || s.ms < 0 || s.ms > 5000))
    )
      throw invalid;
  }
  const browser = await chromium.launch({
    chromiumSandbox: process.env.TEST_DISABLE_SANDBOX !== "1",
    executablePath: process.env.CHROMIUM_PATH,
    proxy: { server: "http://127.0.0.1:1", bypass: "<-loopback>" },
    args: [
      "--disable-quic",
      "--force-webrtc-ip-handling-policy=disable_non_proxied_udp",
    ],
  });
  const close = () => void browser.close().catch(() => {});
  signal.addEventListener("abort", close);
  try {
    await check();
    const context = await browser.newContext({
      viewport: { width: 1440, height: 810 },
      deviceScaleFactor: 2,
      serviceWorkers: "block",
      reducedMotion: "reduce",
      locale: "en-US",
      timezoneId: "UTC",
    });
    const blocked = new Set<string>();
    let count = 0;
    await context.routeWebSocket("**/*", (socket) => {
      blocked.add(new URL(socket.url()).hostname);
      void socket.close();
    });
    // Intercept each hop independently. Chromium owns redirect resolution,
    // method changes, Set-Cookie parsing and the temporary cookie store.
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    const hops = new Map<string, number>();
    await cdp.send("Fetch.enable", {
      patterns: [{ urlPattern: "*", requestStage: "Request" }],
    });
    cdp.on("Fetch.requestPaused", async (event) => {
      const { requestId, request: r, redirectedRequestId } = event;
      const abort = () =>
        cdp
          .send("Fetch.failRequest", {
            requestId,
            errorReason: "BlockedByClient",
          })
          .catch(() => {});
      try {
        const u = new URL(r.url);
        const depth = redirectedRequestId
          ? (hops.get(redirectedRequestId) ?? 5) + 1
          : 0;
        if (
          !allowed(u) ||
          ++count > 200 ||
          depth > 5 ||
          !["GET", "HEAD", "POST"].includes(r.method)
        ) {
          blocked.add(u.hostname);
          await abort();
          return;
        }
        const { address } = await lookup(u.hostname.replace(/^\[|\]$/g, ""), {
          family: u.hostname === "localhost" ? 4 : 0,
        });
        const headers: Record<string, string> = {};
        const origin =
          page.url() === "about:blank"
            ? new URL(startUrl).origin
            : new URL(page.url()).origin;
        for (const [k, v] of Object.entries(r.headers)) {
          const name = k.toLowerCase();
          if (
            ["content-type", "accept"].includes(name) ||
            (name === "authorization" && origin === u.origin)
          )
            headers[name] = v;
        }
        const cookies = (await context.cookies(u.href)).filter(
          (c) => c.domain === u.hostname,
        );
        if (cookies.length)
          headers.cookie = cookies
            .map((c) => c.name + "=" + c.value)
            .join("; ");
        await check();
        const response = await new Promise<{
          status: number;
          headers: http.IncomingHttpHeaders;
          body: Buffer;
        }>((resolve, reject) => {
          const req = (u.protocol === "https:" ? https : http).request(
            u,
            {
              agent: false,
              signal,
              method: r.method,
              headers,
              lookup: (_h, _o, cb) =>
                cb(null, address, address.includes(":") ? 6 : 4),
              autoSelectFamily: false,
            },
            (res) => {
              const chunks: Buffer[] = [];
              let size = 0;
              res.on("data", (b) => {
                if ((size += b.length) > 8388608) res.destroy(Error());
                else chunks.push(b);
              });
              res.on("error", reject);
              res.on("end", () =>
                resolve({
                  status: res.statusCode!,
                  headers: res.headers,
                  body: Buffer.concat(chunks),
                }),
              );
            },
          );
          req.on("error", reject);
          req.end(
            r.postDataEntries?.every((e) => e.bytes)
              ? Buffer.concat(
                  r.postDataEntries.map((e) => Buffer.from(e.bytes!, "base64")),
                )
              : r.postData,
          );
        });
        const { status, headers: received, body } = response;
        const responseHeaders: { name: string; value: string }[] = [];
        for (const name of [
          "content-type",
          "content-encoding",
          "content-security-policy",
          "access-control-allow-origin",
        ]) {
          const value = received[name];
          if (typeof value === "string") responseHeaders.push({ name, value });
        }
        for (const value of received["set-cookie"] ?? [])
          responseHeaders.push({
            name: "Set-Cookie",
            value: value.replace(/;\s*domain\s*=[^;]*/gi, ""),
          });
        if ([301, 302, 303, 307, 308].includes(status) && received.location) {
          const next = new URL(received.location, u);
          if (!allowed(next) || depth >= 5) {
            blocked.add(next.hostname);
            await abort();
            return;
          }
          hops.set(requestId, depth);
          responseHeaders.push({ name: "Location", value: next.href });
        }
        await cdp.send("Fetch.fulfillRequest", {
          requestId,
          responseCode: status,
          responseHeaders,
          body: body.toString("base64"),
        });
      } catch {
        await abort();
      }
    });
    page.setDefaultTimeout(10000);
    await page.goto(startUrl, { timeout: 20000 });
    const shots: any[] = [],
      cam: any[] = [],
      cur: any[] = [],
      clicks: number[] = [],
      sums: string[] = [];
    let t = 0;
    async function shot() {
      await check();
      const i = String(shots.length + 1).padStart(4, "0");
      const png = await page.screenshot({
        animations: "disabled",
        caret: "hide",
        mask: mask.map((s) => page.locator(s)),
        maskColor: "#222222",
        style: mask.length
          ? mask.join(",") + "{visibility:hidden!important}"
          : "",
      });
      writeFileSync(join(dir, i + ".png"), png);
      sums.push(
        createHash("sha256").update(png).digest("hex") + "  " + i + ".png",
      );
      shots.push({ t: t / 1000, i, f: 0 });
    }
    await shot();
    for (const [index, s] of steps.entries()) {
      if (s.do === "wait") {
        await wait(s.ms ?? 500, null, { signal });
        await check();
      } else {
        const el = page.locator(s.target);
        try {
          await el.scrollIntoViewIfNeeded({ timeout: 2500 });
        } catch {
          throw new Fail(
            "TARGET Expected one visible element at step " + (index + 1) + ".",
          );
        }
        const box = await el.boundingBox();
        if (!box)
          throw new Fail("TARGET Missing element at step " + (index + 1) + ".");
        const x = box.x + box.width / 2,
          y = box.y + box.height / 2;
        cur.push({ t: t / 1000, x, y, d: 0.2 });
        if (s.zoomTo) cam.push({ t: t / 1000, x, y, z: s.zoomTo, d: 0.25 });
        await check();
        if (s.do === "click") {
          await el.click();
          clicks.push(t / 1000 + 0.2);
        }
        if (s.do === "type") await el.fill(s.text);
      }
      t += s.do === "wait" ? (s.ms ?? 500) : Math.max(300, s.ms ?? 500);
      await shot();
    }
    writeFileSync(
      join(dir, "recordings.json"),
      JSON.stringify({ seconds: t / 1000 + 0.5, shots, cam, cur, clicks }),
    );
    writeFileSync(join(dir, "SHA256SUMS"), sums.join("\n") + "\n");
    return [...blocked].sort().map((h) => "BLOCKED " + h);
  } finally {
    signal.removeEventListener("abort", close);
    await browser.close();
  }
}
if (import.meta.main) serve("/v1/recordings", record);
