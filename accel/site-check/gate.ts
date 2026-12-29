import http from "node:http";
import https from "node:https";
import { lookup } from "node:dns/promises";
import ipaddr from "ipaddr.js";
import robots from "robots-parser";
import { Fail } from "./service.ts";

// Both browser drivers use synthetic responses. No request is continued in Chromium.
export function gate(
  hosts: string[],
  check: () => Promise<void>,
  signal: AbortSignal,
) {
  const cache = new Map<string, Promise<ReturnType<typeof robots>>>();
  const denied = new Set<string>();
  const refuse = () =>
    new Fail("INVALID Destination, method or redirect refused.");
  let count = 0;
  function allowed(url: URL) {
    return (
      ["http:", "https:"].includes(url.protocol) &&
      !url.username &&
      !url.password &&
      hosts.includes(url.hostname)
    );
  }
  async function send(u: URL, method: string) {
    if (!allowed(u) || ++count > 500) throw refuse();
    const addresses = await lookup(u.hostname.replace(/^\[|\]$/g, ""), {
      all: true,
    });
    if (
      !addresses.length ||
      addresses.some((a) => {
        const ip = ipaddr.process(a.address);
        return (
          ip.range() !== "unicast" &&
          !(ip.range() === "loopback" && process.env.TEST_LOOPBACK === "1")
        );
      })
    )
      throw refuse();
    const { address, family } = addresses[0];
    await check();
    return new Promise<{
      status: number;
      headers: Record<string, string>;
      body: Buffer;
    }>((resolve, reject) => {
      const req = (u.protocol === "https:" ? https : http).request(
        u,
        {
          method,
          agent: false,
          headers: { "User-Agent": "PageCheck" },
          signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]),
          autoSelectFamily: false,
          lookup: (_h, _o, cb) => cb(null, address, family),
        },
        (res) => {
          let size = 0;
          const chunks: Buffer[] = [];
          res.on("data", (b) => {
            if ((size += b.length) > 4194304) res.destroy(refuse());
            else chunks.push(b);
          });
          res.on("error", reject);
          res.on("end", () => {
            const status = res.statusCode || 500;
            if (status >= 300 && status < 400) return reject(refuse());
            const headers: Record<string, string> = {};
            for (const k of [
              "content-type",
              "content-encoding",
              "content-security-policy",
              "x-content-type-options",
            ])
              if (res.headers[k]) headers[k] = String(res.headers[k]);
            resolve({ status, headers, body: Buffer.concat(chunks) });
          });
        },
      );
      req.on("error", reject);
      req.end();
    });
  }
  async function request(raw: string, method = "GET") {
    const u = new URL(raw);
    try {
      if (!allowed(u) || !["GET", "HEAD"].includes(method)) throw refuse();
      if (!cache.has(u.origin)) {
        const policy = new URL("/robots.txt", u);
        cache.set(
          u.origin,
          send(policy, "GET").then((r) => {
            if (
              ![200, 404, 410].includes(r.status) ||
              r.headers["content-encoding"]
            )
              throw refuse();
            return robots(
              policy.href,
              r.status === 200 ? r.body.toString() : "",
            );
          }),
        );
      }
      const rules = await cache.get(u.origin);
      if (rules?.isAllowed(raw, "PageCheck") !== true) throw refuse();
      return await send(u, method);
    } catch (e) {
      denied.add(u.hostname);
      throw e;
    }
  }
  return { request, denied, allowed };
}
