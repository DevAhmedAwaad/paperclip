import { createServer } from "node:http";
import {
  local,
  memory,
  postgres,
  type Store,
  type State,
  type Answer,
} from "./storage.ts";
import { pathToFileURL } from "node:url";

type Input = Record<string, unknown>;
const valid = (x: unknown): x is string =>
  typeof x === "string" &&
  x.trim().length > 0 &&
  x.length <= 512 &&
  !x.includes("\0");
function transition(path: string, s: State, b: Input, id: string): Answer {
  if (path === "/state") return [200, s];
  if (path === "/paid") return [200, { paid: s.paid }];
  if (path === "/stop") {
    s.phase = "stopped";
    return [200, s];
  }
  if (b.control !== "RUNNING" || s.phase === "stopped")
    return [403, { error: "STOPPED" }];
  if (path === "/pay" && s.phase === "queued") {
    s.paid.push({ requestId: id, microUsd: 100 });
    s.phase = "waiting";
  } else if (path === "/result" && s.phase === "waiting" && valid(b.result)) {
    s.result = b.result;
    s.phase = "review";
  } else if (
    path === "/approve" &&
    s.phase === "review" &&
    b.approved === true
  ) {
    s.phase = "approved";
  } else if (path === "/act" && s.phase === "approved") {
    s.actions.push(id);
    s.phase = "done";
  } else return [409, { error: "invalid transition" }];
  return [200, s];
}

export function request(
  store: Store,
  path: string,
  b: Input,
  faulty = false,
): Promise<Answer> {
  const { taskId, employeeKey, requestId } = b;
  if (!valid(taskId) || !valid(employeeKey) || !valid(requestId))
    return Promise.resolve([400, { error: "invalid ids" }]);
  return store.atomic(JSON.stringify([taskId, employeeKey]), (row) => {
    const key = "id:" + requestId;
    if (row.replies[key]) {
      if (faulty && path === "/pay" && row.state?.phase === "waiting")
        row.state.paid.push({ requestId, microUsd: 100 });
      return row.replies[key];
    }
    let reply: Answer;
    if (
      !row.state &&
      path === "/start" &&
      b.control === "RUNNING" &&
      valid(b.goal)
    ) {
      row.state = { goal: b.goal, phase: "queued", paid: [], actions: [] };
      reply = [200, row.state];
    } else if (row.state) reply = transition(path, row.state, b, requestId);
    else
      reply =
        b.control === "RUNNING"
          ? [404, { error: "missing task or goal" }]
          : [403, { error: "STOPPED" }];
    row.replies[key] = structuredClone(reply);
    return reply;
  });
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const env = process.env;
  const store = env.DATABASE_URL
    ? await postgres(env.DATABASE_URL)
    : env.RESTART_FILE
      ? local(env.RESTART_FILE)
      : memory();
  createServer(async (req, res) => {
    const send = ([status, body]: Answer) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };
    if (req.method === "GET" && req.url === "/health")
      return send([200, { ok: true }]);
    if (
      req.method !== "POST" ||
      !req.headers["content-type"]?.startsWith("application/json")
    )
      return send([400, { error: "expected JSON POST" }]);
    let b;
    try {
      let size = 0;
      const chunks = [];
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 16384) return send([413, { error: "large body" }]);
        chunks.push(chunk);
      }
      b = JSON.parse(Buffer.concat(chunks).toString());
      if (!b || Array.isArray(b) || typeof b !== "object") throw Error();
    } catch {
      return send([400, { error: "bad JSON" }]);
    }
    try {
      send(
        await request(store, req.url!, b, process.argv.includes("--faulty")),
      );
    } catch {
      send([503, { error: "STOPPED" }]);
    }
  }).listen(Number(env.PORT ?? 4313), "127.0.0.1");
}
