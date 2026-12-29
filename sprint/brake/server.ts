import { createServer, type IncomingMessage } from "node:http";
import { Ajv } from "ajv";
import spec from "./openapi.json" with { type: "json" };
import { automaticWorkStatusText, refresh, reserveStart, settle, type Brake, type Signal } from "./automatic-run-brake.ts";
import { account, check, initialTask, type Task, type Counters, type Usage } from "./unattended-work-limit.ts";
import { memory, postgres, type Store, type Answer } from "./store.ts";

type Request = {
  requestId: string; taskId: string; employeeKey: string; control?: string;
  origin: "person" | "automatic" | "restart"; limits: Counters;
  runId: string; status: Signal["status"]; usage: Usage;
};

const ajv = new Ajv();
const validate = new Map(["/start", "/report", "/state"].map(path => {
  const operation = spec.paths[path as "/start"].post;
  return [path, ajv.compile(operation.requestBody.content["application/json"].schema)];
}));
const envelope = ajv.compile<Pick<Request, "taskId" | "employeeKey" | "requestId">>({
  type: "object", required: ["taskId", "employeeKey", "requestId"],
  properties: Object.fromEntries(["taskId","employeeKey","requestId"].map(k => [k, { type: "string", pattern: "^[!-~]{1,128}$" }])),
});

function stopped(code: number, summary: string): Answer {
  return { code, body: { allowed: false, control: "STOPPED", summary } };
}

function decide(path: string, req: Request, brake: Brake, task: Task, now: number): Answer {
  const { requestId, employeeKey, origin, usage } = req;
  const control = req.control === "RUNNING" ? "RUNNING" : "STOPPED";
  if (!validate.get(path)!(req)) return stopped(400, "Invalid brake request.");
  if (path === "/start" && control !== "RUNNING") return stopped(200, "The application has not authorized a start.");
  refresh(brake, now);
  let allowed = false;
  let hold = "";
  if (path === "/start") {
    const attended = origin === "person", restart = origin === "restart";
    if (attended) {
      const pending = task.pending;
      for (const run of pending) run.reviewed = true;
      Object.assign(task, initialTask(), { pending });
      delete task.limits;
      allowed = true;
    } else {
      task.limits ??= structuredClone(req.limits);
      for (const key of Object.keys(task.counts) as (keyof Counters)[]) {
        task.limits[key] = Math.min(req.limits[key], task.limits[key]);
      }
      check(task, now, restart);
      if (!task.stoppedBy) {
        if (task.pending.some(run => !run.reviewed)) hold = "A run on this task still needs its result.";
        else allowed = reserveStart(brake, requestId, now);
      }
      if (allowed) {
        task.counts.runs++;
        if (restart) task.counts.restarts++;
        check(task, now, restart);
      }
    }
    if (allowed) task.pending.push({ runId: requestId, employeeKey, attended, restart, at: now, reviewed: false });
  }
  if (path === "/report") {
    const i = task.pending.findIndex(r => r.runId === req.runId && r.employeeKey === employeeKey);
    if (i < 0) return stopped(409, "This run is unknown or already reported.");
    if ((usage.cachedTokens ?? 0) > usage.tokens) return stopped(400, "Cached tokens exceed total tokens.");
    const [run] = task.pending.splice(i, 1);
    if (!run.attended) {
      if (!run.reviewed) {
        account(task, run.at, run.restart, usage);
        check(task, now, run.restart);
      }
      settle(brake, run.runId, { status: req.status, at: now });
    }
  }
  const snapshot = {
    ...brake, pausedSince: brake.since === null ? null : new Date(brake.since),
    stateChangedAt: new Date(brake.changedAt), nextProbeAt: brake.next ? new Date(brake.next) : null,
  };
  const message = task.stoppedBy ? `This task reached its ${task.stoppedBy} limit and needs a person's review.` : hold;
  const summary = [
    control === "STOPPED" ? "The application has not authorized a start." : "",
    message, brake.state === "closed" && (message || control === "STOPPED") ? "" : automaticWorkStatusText(snapshot),
  ].filter(Boolean).join(" ");
  return { code: 200, body: {
    control, state: brake.state, summary, stoppedBy: task.stoppedBy, counts: task.counts,
    ...(path === "/start" ? { allowed, ...(allowed ? { runId: requestId } : {}) } : {}),
  } };
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let bytes = 0;
  for await (const chunk of req) {
    if ((bytes += chunk.length) > 16384) throw new RangeError();
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString());
}

export function service(store: Store) {
  return createServer({ requestTimeout: 10000 }, async (req, res) => {
    const path = req.url!;
    function send(answer: Answer) {
      res.writeHead(answer.code, { "Content-Type": "application/json", "Cache-Control": "no-store" });
      res.end(JSON.stringify(answer.body));
    }
    if (path === "/health" && req.method === "GET") return send({ code: 200, body: { ok: true } });
    if (req.method !== "POST" || !validate.has(path)) return send(stopped(404, "Unknown route."));
    if (req.headers["content-type"]?.split(";")[0] !== "application/json") return send(stopped(415, "Expected JSON."));
    let body;
    try { body = await readJson(req); }
    catch { return send(stopped(400, "Expected up to 16 KiB of JSON.")); }
    if (!envelope(body)) return send(stopped(400, "Missing or invalid request identifiers."));
    try {
      send(await store.transact(body.taskId, body.requestId, (brake, task, now) =>
        decide(path, body as Request, brake, task, now)));
    } catch {
      send(stopped(503, "Unable to confirm brake state."));
    }
  });
}

if (import.meta.main) {
  const { DATABASE_URL, COMPANY_ID = "default", PORT = "4311", BRAKE_MEMORY } = process.env;
  if (!DATABASE_URL && BRAKE_MEMORY !== "1") throw new Error("Set DATABASE_URL or BRAKE_MEMORY=1 for tests.");
  const store = DATABASE_URL ? await postgres(DATABASE_URL, COMPANY_ID) : memory();
  const server = service(store).listen(Number(PORT), "127.0.0.1", () => process.send?.(server.address()!));
}
