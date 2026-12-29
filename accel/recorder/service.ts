import { createServer } from "node:http";
import { createHash, timingSafeEqual } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import {
  mkdirSync,
  rmSync,
  renameSync,
  readdirSync,
  readFileSync,
} from "node:fs";
import { join } from "node:path";

export class Fail extends Error {}
type Handler = (
  job: any,
  dir: string,
  check: () => Promise<void>,
  signal: AbortSignal,
) => Promise<string[] | void>;
const digest = (s: string | Buffer) => createHash("sha256").update(s).digest();
const canonical = (x: any): string =>
  Array.isArray(x)
    ? "[" + x.map(canonical).join(",") + "]"
    : x && typeof x === "object"
      ? "{" +
        Object.keys(x)
          .sort()
          .map((k) => JSON.stringify(k) + ":" + canonical(x[k]))
          .join(",") +
        "}"
      : JSON.stringify(x);
const answer = (state: string, reason?: string) => ({
  state,
  reason,
  files: [],
  warnings: [],
});
const valid = (s: any) =>
  typeof s === "string" && /^[a-zA-Z0-9_-]{1,96}$/.test(s);
export function serve(route: string, run: Handler, timeout = 120000) {
  const {
    SERVICE_TOKEN: key,
    OUTPUT_DIR: root,
    CONTROL_URL: base,
    PORT,
  } = process.env;
  if (
    !root ||
    !key ||
    key.length < 32 ||
    !base ||
    !/^http:\/\/(127\.0\.0\.1|\[::1\])(:\d+)?$/.test(base)
  )
    throw Error("Check service environment");
  mkdirSync(root, { recursive: true });
  const db = new DatabaseSync(join(root, ".requests.sqlite"));
  db.exec(
    "CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY, hash TEXT, result TEXT)",
  );
  const save = db.prepare("UPDATE jobs SET result=? WHERE id=?");
  const clear = (id: string) => {
    for (const suffix of [".tmp", ""])
      rmSync(join(root, id + suffix), {
        recursive: true,
        force: true,
        maxRetries: 3,
      });
  };
  for (const row of db
    .prepare("SELECT id FROM jobs WHERE result IS NULL")
    .all()) {
    clear(String(row.id));
    save.run(
      JSON.stringify(answer("failed", "INTERRUPTED Job was interrupted.")),
      row.id,
    );
  }
  const pending = new Map<string, Promise<any>>();
  async function execute(job: any, token: string) {
    const { requestId: id, taskId, employeeKey } = job;
    const start = Date.now(),
      dir = join(root!, id + ".tmp");
    const controller = new AbortController(),
      signal = controller.signal;
    const check = async () => {
      signal.throwIfAborted();
      try {
        const res = await fetch(base + "/v1/tasks/" + taskId + "/stop", {
          headers: { Authorization: "Bearer " + token },
          redirect: "error",
          signal: AbortSignal.any([signal, AbortSignal.timeout(1000)]),
        });
        const body = await res.json();
        if (
          res.status !== 200 ||
          body.state !== "running" ||
          Object.keys(body).length !== 1
        )
          throw Error();
      } catch {
        controller.abort(new Fail("STOPPED Control did not confirm running."));
      }
      signal.throwIfAborted();
    };
    const clock = setInterval(() => void check().catch(() => {}), 1000);
    const end = setTimeout(
      () => controller.abort(new Fail("TIME Job exceeded its time limit.")),
      timeout,
    );
    let result: any;
    try {
      await check();
      mkdirSync(dir);
      const warnings = (await run(job, dir, check, signal)) || [];
      const files = readdirSync(dir)
        .sort()
        .map((name) => {
          const b = readFileSync(join(dir, name));
          return { name, sha256: digest(b).toString("hex"), bytes: b.length };
        });
      await check();
      renameSync(dir, join(root!, id));
      result = { state: "done", warnings, files };
    } catch (e) {
      clear(id);
      const failure = signal.reason || e;
      const reason =
        failure instanceof Fail
          ? failure.message
          : "ERROR Job could not complete.";
      result = answer(
        reason.startsWith("STOPPED")
          ? "stopped"
          : reason.startsWith("INVALID")
            ? "refused"
            : "failed",
        reason,
      );
    } finally {
      clearInterval(clock);
      clearTimeout(end);
    }
    save.run(JSON.stringify(result), id);
    console.log(
      JSON.stringify({
        id,
        task: digest(taskId).toString("hex"),
        employee: digest(employeeKey).toString("hex"),
        state: result.state,
        ms: Date.now() - start,
        hashes: result.files.map((f: any) => f.sha256),
      }),
    );
    return result;
  }
  return createServer(async (req, res) => {
    const send = (code: number, data: any) => {
      res.writeHead(code, { "content-type": "application/json" });
      res.end(JSON.stringify(data));
    };
    const refuse = (code: number, why: string) =>
      send(code, answer("refused", why));
    if (req.url === "/health" && req.method === "GET")
      return send(200, { ok: true });
    if (
      !timingSafeEqual(
        digest(req.headers.authorization || ""),
        digest("Bearer " + key),
      )
    )
      return refuse(401, "AUTH Authorization required.");
    if (req.url !== route || req.method !== "POST")
      return refuse(404, "ROUTE Unknown endpoint.");
    const token = req.headers["x-run-token"];
    if (typeof token !== "string" || !token)
      return refuse(401, "RUN Missing run token.");
    try {
      let size = 0;
      const chunks = [];
      for await (const b of req) {
        if ((size += b.length) > 12 * 1024 * 1024)
          return refuse(413, "SIZE Request exceeds 12 MiB.");
        chunks.push(b);
      }
      const job = JSON.parse(Buffer.concat(chunks).toString());
      const id = job.requestId;
      if (
        typeof id !== "string" ||
        !/^[a-f\d]{8}(-[a-f\d]{4}){3}-[a-f\d]{12}$/.test(id) ||
        !valid(job.taskId) ||
        !valid(job.employeeKey)
      )
        return refuse(400, "INVALID Check identifiers.");
      const hash = digest(canonical(job)).toString("hex");
      const row = db.prepare("SELECT * FROM jobs WHERE id=?").get(id);
      if (row) {
        if (row.hash !== hash)
          return refuse(409, "CONFLICT Request identifier reused.");
        return send(
          200,
          row.result ? JSON.parse(String(row.result)) : await pending.get(id),
        );
      }
      if (pending.size) return refuse(503, "BUSY One job is already active.");
      db.prepare("INSERT INTO jobs VALUES (?,?,NULL)").run(id, hash);
      const promise = execute(job, token).finally(() => pending.delete(id));
      pending.set(id, promise);
      send(200, await promise);
    } catch {
      refuse(400, "INVALID Could not process request.");
    }
  }).listen(Number(PORT ?? 8080), "127.0.0.1");
}
