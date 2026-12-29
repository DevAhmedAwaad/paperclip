import { decode } from "./json.ts";
import { createServer } from "node:http";
import { execute } from "./service.ts";
import { postgres, Memory, type Storage } from "./storage.ts";

export function server(store: Storage) {
  return createServer(async (req, res) => {
    const send = (status: number, body: unknown) =>
      res
        .writeHead(status, {
          "Content-Type": "application/json",
          "Cache-Control": "no-store",
        })
        .end(JSON.stringify(body));
    if (req.method === "GET" && req.url === "/health")
      return send(200, { ok: true });
    if (req.method !== "POST") return send(405, { error: "method" });
    if (
      req.headers.origin ||
      req.headers["content-type"]?.split(";")[0] !== "application/json"
    )
      return send(415, { error: "application_json_required" });
    const parts: Buffer[] = [];
    let size = 0,
      input;
    try {
      for await (const part of req) {
        size += part.length;
        if (size > 2097152) return send(413, { error: "request_too_large" });
        parts.push(part);
      }
      input = decode(
        new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(parts)),
      );
    } catch {
      return send(400, { error: "invalid_json" });
    }
    try {
      const { status, body } = await execute(store, req.url!, input);
      send(status, body);
    } catch {
      send(503, { error: "STOPPED" });
    }
  });
}

if (import.meta.main) {
  const store = process.env.DATABASE_URL
    ? await postgres(process.env.DATABASE_URL)
    : new Memory();
  const instance = server(store).listen(
    Number(process.env.PORT ?? 4312),
    "127.0.0.1",
  );
  process.once("SIGTERM", () => instance.close(() => void store.close()));
}
