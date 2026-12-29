// Child process. The only database is a disposable, embedded SQLite file.
import { DatabaseSync } from "node:sqlite";
import { createServer } from "node:http";
import { registerHooks } from "node:module";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { once } from "node:events";
// The SQLite fixture never opens a network database. Refuse any attempt.
registerHooks({
  resolve(name, ctx, next) {
    if (name === "pg")
      return {
        shortCircuit: true,
        url: "data:text/javascript,export default Object.freeze({})",
      };
    return next(name, ctx);
  },
});
const { request } = await import("../../sprint/restart/engine.ts");
const { local } = await import("../../sprint/restart/storage.ts");
const marker = process.argv[3] + ".event";
function remember(value: string) {
  writeFileSync(marker, value);
}
function triggered() {
  const tag = existsSync(marker) ? readFileSync(marker, "utf8") : "";
  if (tag.startsWith("outage/"))
    return (
      process.argv[4] === "outage" && realNow() - Number(tag.slice(7)) >= 30000
    );
  return tag === process.argv[4];
}
const realNow = Date.now;
let fault = "";
let resume: () => void;
let clock = 0;
Date.now = () => realNow() + clock;
const exec = DatabaseSync.prototype.exec;
DatabaseSync.prototype.exec = function (sql: string) {
  if (sql === "COMMIT" && fault === "kill") {
    // The original store has executed its row write but has not committed.
    remember("kill");
    process.kill(process.pid, "SIGKILL");
    throw Error("termination failed");
  }
  if (sql === "COMMIT" && fault === "full") {
    exec.call(this, "PRAGMA max_page_count=1");
    try {
      exec.call(this, "CREATE TABLE fill AS SELECT zeroblob(262144) AS bytes");
    } catch (e: any) {
      if (e.errcode === 13) {
        remember("full");
        process.send!({ full: true });
      }
      throw e;
    }
  }
  exec.call(this, sql);
};
const store = local(process.argv[3]);
process.on("message", (mode: string) => {
  fault = mode;
  if (mode === "outage") remember("outage/" + realNow());
  if (mode === "forward" || mode === "backward") remember(mode);
  if (mode === "resume") resume();
  const before = Date.now();
  clock = mode === "forward" ? 86400000 : mode === "backward" ? -86400000 : 0;
  process.send!({
    mode,
    jump: Date.now() - before,
    peak: process.resourceUsage().maxRSS,
  });
});
const server = createServer(async (req, res) => {
  if (req.method === "GET" && req.url === "/health") {
    res.end('{"ok":true}');
    return;
  }
  if (
    req.method !== "POST" ||
    !req.headers["content-type"]?.startsWith("application/json")
  ) {
    res.writeHead(400).end("{}");
    return;
  }
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    if ((size += chunk.length) > 16384) {
      res.writeHead(413).end("{}");
      return;
    }
    chunks.push(chunk);
  }
  let payload;
  try {
    payload = JSON.parse(Buffer.concat(chunks).toString());
  } catch {
    res.writeHead(400).end("{}");
    return;
  }
  if (req.url === "/start" && typeof payload?.goal === "string" && payload.goal.length > 512) {
    res.writeHead(400).end("{}");
    return;
  }
  if (fault === "pause") {
    remember("pause");
    process.send!({ paused: true });
    await new Promise<void>((r) => (resume = r));
  }
  if (req.url === "/start") remember("");
  try {
    const [status, answer] = await request(
      store,
      req.url!,
      payload,
      triggered(),
    );
    if (fault === "drop") {
      remember("drop");
      process.send!({ committed: status });
      res.destroy();
      return;
    }
    res
      .writeHead(status, { "content-type": "application/json" })
      .end(JSON.stringify(answer));
  } catch {
    res.writeHead(503).end("{}");
  }
}).listen(0, "127.0.0.1");
await once(server, "listening");
process.send!({
  port: (server.address() as any).port,
  rss: process.memoryUsage().rss,
});
process.on("disconnect", () => process.exit());
