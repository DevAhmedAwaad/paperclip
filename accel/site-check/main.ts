import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { gate } from "./gate.ts";
import { Fail, serve } from "./service.ts";

const args = [
  "--proxy-server=http://127.0.0.1:1",
  "--proxy-bypass-list=<-loopback>",
  "--disable-quic",
  "--force-webrtc-ip-handling-policy=disable_non_proxied_udp",
  "--disable-background-networking",
];
async function speed(
  url: string,
  g: ReturnType<typeof gate>,
  signal: AbortSignal,
  path: string,
) {
  const { default: lighthouse } = await import("lighthouse");
  const { default: puppeteer } = await import("puppeteer-core");
  signal.throwIfAborted();
  const browser = await puppeteer.launch({
    executablePath: path,
    pipe: true,
    args:
      process.env.TEST_DISABLE_SANDBOX === "1"
        ? [...args, "--no-sandbox"]
        : args,
  });
  const close = () => void browser.close().catch(() => {});
  signal.addEventListener("abort", close);
  try {
    signal.throwIfAborted();
    const page = await browser.newPage();
    await page.setBypassServiceWorker(true);
    await page.setRequestInterception(true);
    page.on("request", async (r) => {
      try {
        await r.respond(await g.request(r.url(), r.method()));
      } catch {
        await r.abort().catch(() => {});
      }
    });
    const result = await lighthouse(
      url,
      {
        logLevel: "silent",
        onlyAudits: ["first-contentful-paint", "largest-contentful-paint"],
        throttlingMethod: "provided",
        disableStorageReset: true,
      },
      undefined,
      page,
    );
    const audits = result!.lhr.audits;
    return {
      firstPaintMs: audits["first-contentful-paint"].numericValue,
      largestPaintMs: audits["largest-contentful-paint"].numericValue,
    };
  } finally {
    signal.removeEventListener("abort", close);
    await browser.close();
  }
}

export async function audit(
  job: any,
  dir: string,
  check: () => Promise<void>,
  signal: AbortSignal,
) {
  const { pages, allowedHosts, maxPages, delayMs } = job;
  if (
    !Array.isArray(pages) ||
    !pages.length ||
    !Number.isInteger(maxPages) ||
    pages.length > maxPages ||
    maxPages > 10 ||
    !Array.isArray(allowedHosts) ||
    allowedHosts.length > 16 ||
    !allowedHosts.every(
      (s) => typeof s === "string" && /^[a-z0-9.-]+$/.test(s),
    ) ||
    !Number.isInteger(delayMs) ||
    delayMs < 0 ||
    delayMs > 5000
  )
    throw new Fail("INVALID Check page, host or delay limits.");
  const g = gate(allowedHosts, check, signal);
  if (
    !pages.every(
      (s) => typeof s === "string" && URL.canParse(s) && g.allowed(new URL(s)),
    )
  )
    throw new Fail("INVALID Destination refused.");
  const { chromium } = await import("playwright");
  const { default: AxeBuilder } = await import("@axe-core/playwright");
  const path = process.env.CHROMIUM_PATH || chromium.executablePath();
  const findings: any[] = [],
    reports: any[] = [];
  for (const [index, url] of pages.entries()) {
    if (index) await wait(delayMs, null, { signal });
    await check();
    function unavailable(status: number) {
      reports.push({ url, unavailable: true });
      findings.push({
        id: index + "-" + findings.length,
        page: url,
        severity: "error",
        rule: "unavailable",
        evidence: status,
        suggestion: "Check the URL, access policy and server availability.",
      });
    }
    let documentResponse;
    try {
      documentResponse = await g.document(url);
    } catch {
      signal.throwIfAborted();
      await check();
      unavailable(0);
      continue;
    }
    const { finalUrl, status, headers, body } = documentResponse;
    if (status >= 400) {
      unavailable(status);
      continue;
    }
    await check();
    const browser = await chromium.launch({
      chromiumSandbox: process.env.TEST_DISABLE_SANDBOX !== "1",
      args,
      executablePath: path,
    });
    const close = () => void browser.close().catch(() => {});
    signal.addEventListener("abort", close);
    try {
      signal.throwIfAborted();
      const context = await browser.newContext({
        serviceWorkers: "block",
        viewport: { width: 1440, height: 900 },
      });
      await context.routeWebSocket("**/*", (ws) => void ws.close());
      let first = true;
      await context.route("**/*", async (route) => {
        try {
          const r = route.request();
          if (
            first &&
            r.isNavigationRequest() &&
            r.url().split("#")[0] === finalUrl.split("#")[0]
          ) {
            first = false;
            await route.fulfill({ status, headers, body });
          } else await route.fulfill(await g.request(r.url(), r.method()));
        } catch {
          await route.abort().catch(() => {});
        }
      });
      const page = await context.newPage();
      let response;
      try {
        response = await page.goto(finalUrl);
      } catch {
        signal.throwIfAborted();
        await check();
        unavailable(0);
        continue;
      }
      const data = await page.evaluate(() => ({
        lang: document.documentElement.lang,
        dir: document.dir,
        text: document.body.innerText,
        title: document.title,
        description: document.querySelector<HTMLMetaElement>(
          "meta[name=description]",
        )?.content,
        viewport: document.querySelector<HTMLMetaElement>("meta[name=viewport]")
          ?.content,
        canonical: document.querySelector<HTMLLinkElement>(
          "link[rel=canonical]",
        )?.href,
        counterparts: [
          ...document.querySelectorAll<HTMLLinkElement>(
            "link[rel=alternate][hreflang]",
          ),
        ].map((e) => ({ lang: e.hreflang, href: e.href })),
        headings: [
          ...document.querySelectorAll<HTMLElement>("h1,h2,h3,h4,h5,h6"),
        ].map((h) => ({ level: +h.tagName[1], text: h.innerText })),
        actions: [...document.querySelectorAll<HTMLElement>("button,a[href]")]
          .filter((e) => e.getClientRects().length)
          .map((e) => e.innerText.trim())
          .filter(Boolean),
        links: [...new Set([...document.links].map((e) => e.href))],
        missingAlt: document.querySelectorAll("img:not([alt])").length,
      }));
      const add = (
        rule: string,
        evidence: string | number,
        suggestion: string,
        selector?: string,
        severity = "warning",
      ) =>
        findings.push({
          id: index + "-" + findings.length,
          page: url,
          severity,
          rule,
          evidence,
          suggestion,
          selector,
        });
      if (!response?.ok())
        add("http", response?.status() || 0, "Serve a successful response.");
      for (const k of [
        "title",
        "description",
        "viewport",
        "canonical",
      ] as const)
        if (!data[k]?.trim()) add(k, 0, "Provide " + k + ".");
      const lang = data.lang.split("-")[0];
      if (!["en", "ar"].includes(lang))
        add("language", data.lang || 0, "Set the page language.");
      if (data.dir !== (lang === "ar" ? "rtl" : "ltr"))
        add("direction", data.dir || 0, "Set the reading direction.");
      if (
        !data.counterparts.some(
          (c) =>
            c.lang.split("-")[0] === (lang === "ar" ? "en" : "ar") &&
            URL.canParse(c.href) &&
            g.allowed(new URL(c.href)),
        )
      )
        add("counterpart", 0, "Link the other language.");
      const h1 = data.headings.filter((h) => h.level === 1).length;
      if (h1 !== 1) add("h1", h1, "Use one main heading.");
      let prev = 0;
      for (const h of data.headings) {
        if (h.level > prev + 1)
          add("heading-gap", h.level, "Avoid skipping heading levels.");
        if (!h.text.trim()) add("empty-heading", 0, "Name this heading.");
        prev = h.level;
      }
      if (!data.text.trim()) add("text", 0, "Supply visible text.");
      if (!data.actions.length) add("action", 0, "Name a visible action.");
      if (data.missingAlt)
        add("alt", data.missingAlt, "Give images alternative text.");
      const axe = await new AxeBuilder({ page }).analyze();
      for (const v of axe.violations)
        for (const node of v.nodes)
          add(
            "axe-" + v.id,
            node.html,
            v.help,
            node.target.join(" "),
            v.impact || "warning",
          );
      let previousLink = false;
      for (const link of data.links
        .filter((s) => URL.canParse(s) && g.allowed(new URL(s)))
        .slice(0, 50)) {
        if (previousLink) {
          await wait(delayMs, null, { signal });
          await check();
        }
        previousLink = true;
        try {
          const r = await g.request(link, "HEAD");
          if (r.status >= 400) add("broken-link", r.status, "Check " + link);
        } catch {
          signal.throwIfAborted();
          await check();
          add("refused-link", link, "Verify destination and access policy.");
        }
      }
      for (const [name, width, height] of [
        ["desktop", 1440, 900],
        ["phone", 390, 844],
      ] as const) {
        await page.setViewportSize({ width, height });
        await page.screenshot({
          path: join(dir, index + "-" + name + ".png"),
          animations: "disabled",
        });
      }
      reports.push({ url, finalUrl, ...data });
    } finally {
      signal.removeEventListener("abort", close);
      await browser.close();
    }
    await check();
    try {
      reports[index].speed = await speed(finalUrl, g, signal, path);
    } catch {
      signal.throwIfAborted();
      await check();
      findings.push({
        id: index + "-" + findings.length,
        page: url,
        severity: "warning",
        rule: "speed-unavailable",
        evidence: 0,
        suggestion: "Retry the paint measurement.",
      });
    }
  }
  writeFileSync(
    join(dir, "report.json"),
    JSON.stringify({ pages: reports, findings }, null, 2),
  );
  return [...g.denied].map((h) => "BLOCKED " + h);
}
if (import.meta.main) serve("/v1/site-checks", audit);
