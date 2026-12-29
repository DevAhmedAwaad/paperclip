import { createHash } from "node:crypto";
import { createServer, type IncomingMessage } from "node:http";
import { z } from "zod";
import { catalog } from "./catalog.js";
import { HttpError } from "./server/src/errors.js";
import type { Reply, Store } from "./storage.js";

const id = z.string().trim().min(1).max(200);
const identity = z.object({ taskId: id, employeeKey: id, requestId: id });
const call = identity.extend({
  connector: id, action: id, args: z.record(z.string(), z.unknown()),
  secret: z.string().min(1).max(4096).regex(/^[!-~]+$/),
  control: z.literal("RUNNING"),
  approval: z.object({ approved: z.literal(true), hash: z.string() }).optional(),
}).strict();
type Call = z.infer<typeof call>;
type Options = { gatewayPort?: number; timeoutMs?: number; maxBytes?: number };
const sha = (input: string) => createHash("sha256").update(input).digest("hex");
const fail = (status: number, error: string): Reply => ({ status, body: { error } });

function canonical(value: unknown): string {
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  if (value && typeof value === "object") {
    const obj = value as Record<string, unknown>;
    return "{" + Object.keys(obj).sort().map(k => JSON.stringify(k) + ":" + canonical(obj[k])).join(",") + "}";
  }
  return JSON.stringify(value);
}
export function approvalHash({ taskId, employeeKey, requestId, connector, action, args }: Omit<Call, "control" | "secret">) {
  return sha(canonical({ taskId, employeeKey, requestId, connector, action, args }));
}

// Paperclip exposes numeric search costs in USD. Move conversion to the
// integration boundary and reject unsafe integer results.
const amounts = new Set(["cost", "balance", "totalDeposited", "dailySpendLimit", "cpc", "lowTopOfPageBid", "highTopOfPageBid"]);
function currency(key: string, value: unknown) {
  if (typeof value !== "number" || !amounts.has(key)) return value;
  const micros = Math.round(value * 1e6);
  if (!Number.isSafeInteger(micros)) throw Error();
  return micros;
}

async function invoke(input: unknown, options: Options): Promise<Reply> {
  const parsed = call.safeParse(input);
  if (!parsed.success) return fail(403, "STOPPED");
  const req = parsed.data;
  const { connector, action, secret, args, approval } = req;
  const adapter = catalog.get(connector);
  const op = adapter?.operations.find(x => x.name === action);
  if (!adapter || !op) return fail(403, "ACTION_REFUSED");
  if (op.risk !== "read" && approval?.hash !== approvalHash(req)) return fail(403, "APPROVAL_REQUIRED");
  const { gatewayPort, timeoutMs = 5000, maxBytes = 1024 * 1024 } = options;
  if (!gatewayPort || !Number.isInteger(gatewayPort) || gatewayPort < 1 || gatewayPort > 65535)
    return fail(503, "STOPPED");
  const headers: Record<string, string> = connector === "kit"
    ? { "X-Kit-Api-Key": secret }
    : { Authorization: (connector === "buttondown" ? "Token " : "Bearer ") + secret };
  const signal = AbortSignal.timeout(timeoutMs);
  let refusal: Reply | undefined;
  try {
    const client = adapter.client(headers, async (url, init) => {
      if (!url.startsWith(adapter.base + "/")) throw Error();
      const target = new URL(url);
      const wire = new Headers(init.headers);
      wire.set("x-request-id", encodeURIComponent(req.requestId));
      wire.set("x-task-id", encodeURIComponent(req.taskId));
      wire.set("x-employee-key", encodeURIComponent(req.employeeKey));
      const response = await fetch("http://127.0.0.1:" + gatewayPort + "/" + connector + target.pathname + target.search,
        { ...init, signal, headers: wire, redirect: "error" });
      if (!response.ok) {
        refusal = response.status === 429 ? fail(429, "RATE_LIMIT")
          : [401,403].includes(response.status) ? fail(401, "SIGN_IN_FAILED")
          : undefined;
        return response;
      }
      const parts: Uint8Array[] = [];
      let size = 0;
      if (response.body) for await (const chunk of response.body) {
        size += chunk.length;
        if (size > maxBytes) {
          refusal = fail(502, "ANSWER_TOO_LARGE");
          throw Error();
        }
        parts.push(chunk);
      }
      return new Response(parts.length ? Buffer.concat(parts) : null, { status: response.status, headers: response.headers });
    }, signal, Date.now() + timeoutMs);
    const result = await client.invoke(action, args);
    const json = JSON.stringify({ result }, (key, value) => {
      if (connector === "dataforseo") return currency(key, value);
      // Foreign currency and variable minor units require application FX policy.
      if (connector === "eventbrite" && ["costs", "ticket_availability", "fee", "gross"].includes(key)) return undefined;
      if (connector === "capsule-crm" && ["expectedValue", "value", "totalValue"].includes(key) && value?.currency) return undefined;
      return value;
    });
    const variants = [secret, encodeURIComponent(secret), Buffer.from(secret).toString("base64")];
    if (connector === "dataforseo") variants.push(...secret.split(":").filter(Boolean));
    if (variants.some(token => json.includes(token) || json.includes(JSON.stringify(token).slice(1,-1)))) {
      return fail(502, "UNSAFE_RESPONSE");
    }
    if (Buffer.byteLength(json) > maxBytes) return fail(502, "ANSWER_TOO_LARGE");
    return { status: 200, body: JSON.parse(json) };
  } catch (err) {
    if (refusal) return refusal;
    if (signal.aborted || (err instanceof HttpError && err.status === 504)) return fail(504, "TIMEOUT");
    if (err instanceof HttpError && err.status === 422) return fail(422, "INVALID_INPUT");
    return fail(502, op.risk === "read" ? "STOPPED" : "STOPPED_OUTCOME_UNKNOWN");
  }
}

async function read(req: IncomingMessage) {
  let length = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    length += chunk.length;
    if (length > 256 * 1024) throw new RangeError();
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}
export function service(store: Store, options: Options) {
  return createServer({ requestTimeout: 10000, headersTimeout: 5000 }, async (req, res) => {
    const send = ({ status, body }: Reply) => {
      res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
      res.end(JSON.stringify(body));
    };
    if (req.method === "GET" && req.url === "/health") return send({ status: 200, body: { ok: true } });
    if (req.method !== "POST" || req.url !== "/run") return send(fail(404, "NOT_FOUND"));
    if (req.headers["content-type"]?.split(";")[0] !== "application/json") return send(fail(415, "JSON_REQUIRED"));
    try {
      const input = await read(req);
      const ids = identity.safeParse(input);
      if (!ids.success) return send(fail(400, "INVALID_IDENTITY"));
      const owner = sha(JSON.stringify([ids.data.taskId, ids.data.employeeKey]));
      const reply = await store.once(sha(ids.data.requestId), owner, async () => {
        try { return { owner, ...await invoke(input, options) }; }
        catch { return { owner, ...fail(403, "STOPPED") }; }
      });
      send(reply.owner === owner ? reply : fail(403, "REQUEST_ID_CONFLICT"));
    } catch (error) {
      send(error instanceof RangeError ? fail(413, "INPUT_TOO_LARGE")
        : error instanceof SyntaxError ? fail(400, "INVALID_JSON") : fail(503, "STOPPED"));
    }
  });
}
