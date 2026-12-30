import { headers } from "./mime.ts";
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";

type Stamp = { dateTime: string; timeZone: string };
type Meeting = { id: string; start: Stamp; end: Stamp; subject: string };
type Mail = Omit<ReturnType<typeof headers>, "parents"> & {
  conversationId: string;
  id: string;
  parentFolderId: string;
  isDraft: boolean;
  subject: string;
};
type Trace = { time: string; method: string; path: string; accepted: boolean };
const statuses: Record<number, string> = {
  400: "BadRequest",
  401: "InvalidAuthenticationToken",
  403: "ErrorAccessDenied",
  404: "ErrorItemNotFound",
  410: "syncStateNotFound",
  413: "RequestEntityTooLarge",
  429: "TooManyRequests",
  500: "InternalServerError",
};
function when(value: Stamp) {
  if (value?.timeZone !== "UTC" || typeof value.dateTime !== "string")
    return NaN;
  return Date.parse(value.dateTime.replace(/Z?$/, "Z"));
}

export function fixture(now = Date.now) {
  let remaining = 0, until = 0;
  const trace: Trace[] = [];
  const tokens = new Map<string, { until: number; scopes: string[] }>();
  const mail = new Map<string, Mail>();
  const conversations = new Map<string, string>();
  const raw = new Map<string, Buffer>();
  const events = new Map<string, Meeting>();
  const changes: {
    folder: string;
    receivedDateTime: string;
    item: Mail | { id: string; "@removed": { reason: string } };
  }[] = [];
  function save(bytes: Buffer, folder: string, id: string = randomUUID()) {
    const prev = mail.get(id);
    if (prev)
      changes.push({
        folder: prev.parentFolderId,
        receivedDateTime: prev.receivedDateTime,
        item: { id, "@removed": { reason: "changed" } },
      });
    const { parents, ...metadata } = headers(bytes, now());
    const internetMessageId =
      metadata.internetMessageId ||
      prev?.internetMessageId ||
      "<" + id + "@example.org>";
    const conversationId =
      prev?.conversationId ??
      parents.map((p) => conversations.get(p)).find(Boolean) ??
      randomUUID();
    conversations.set(internetMessageId, conversationId);
    const item = {
      id,
      parentFolderId: folder,
      isDraft: folder === "drafts",
      ...metadata,
      internetMessageId,
      conversationId,
    };
    raw.set(id, bytes);
    mail.set(id, item);
    changes.push({ folder, item, receivedDateTime: item.receivedDateTime });
    return item;
  }

  return createServer(async (req, res) => {
    const url = new URL("http://127.0.0.1" + req.url);
    const path = url.pathname;
    const query = url.searchParams;
    const method = req.method!;
    const post = method === "POST";
    const get = method === "GET";
    const fault = req.headers["x-fault"];
    const entry = {
      time: new Date(now()).toISOString(),
      method,
      path,
      accepted: false,
    };
    trace.push(entry);
    function reply(status: number, value?: unknown) {
      entry.accepted = status < 300;
      if (fault === "cut-after" && entry.accepted) return res.destroy();
      res.statusCode = status;
      res.setHeader(
        "content-type",
        Buffer.isBuffer(value) ? "text/plain" : "application/json",
      );
      res.end(Buffer.isBuffer(value) ? value : JSON.stringify(value));
    }
    function fail(status: number) {
      const code = statuses[status] ?? "ServiceUnavailable";
      if (status === 429) res.setHeader("Retry-After", until > now() ? String(Math.ceil((until - now()) / 1000)) : "5");
      return reply(status, {
        error: {
          code,
          message: "Local fixture returned " + status + ".",
          innerError: { date: entry.time, "request-id": randomUUID() },
        },
      });
    }

    try {
      if (fault === "cut-before") return res.destroy();
      if (fault === "slow") await sleep(250);
      if (typeof fault === "string" && /^(401|403|429|5\d\d)$/.test(fault))
        return fail(+fault);
      if (get && path === "/_requests") return reply(200, trace);

      let size = 0;
      const chunks: Buffer[] = [];
      for await (const chunk of req.iterator({ destroyOnReturn: false })) {
        if ((size += chunk.length) > 1048576) {
          req.resume();
          return fail(413);
        }
        chunks.push(chunk);
      }
      const bytes = Buffer.concat(chunks);
      const body = bytes.toString();
      if (post && (path === "/_inbox" || path === "/_junk")) {
        const mime = /\r?\n\r?\n/.test(body)
          ? bytes
          : Buffer.from(body, "base64");
        if (
          !/^[!-9;-~]+:/.test(mime.toString()) ||
          !/\r?\n\r?\n/.test(mime.toString())
        )
          return fail(400);
        return reply(201, save(mime, path === "/_junk" ? "junkemail" : "inbox"));
      }
      if (post && /^\/(?:[^/]+\/oauth2\/v2\.0\/)?token$/.test(path)) {
        const form = new URLSearchParams(body);
        const ttl = Number(form.get("expires_in") ?? 3600);
        if (!Number.isInteger(ttl) || ttl < 0 || ttl > 86400) return fail(400);
        const key = randomUUID();
        const scopes = (
          form.get("scope") ?? "Mail.ReadWrite Mail.Send Calendars.ReadWrite"
        ).split(" ");
        tokens.set(key, { until: now() + ttl * 1000, scopes });
        return reply(200, {
          token_type: "Bearer",
          access_token: key,
          expires_in: ttl,
          scope: scopes.join(" "),
        });
      }
      if (post && path === "/_limit") {
        const { requests, seconds } = JSON.parse(body);
        if ((requests === undefined) === (seconds === undefined)) return fail(400);
        const n = requests ?? seconds;
        if (!Number.isSafeInteger(n) || n < 1 || n > 86400) return fail(400);
        remaining = requests ?? 0;
        until = seconds ? now() + seconds * 1000 : 0;
        return reply(204);
      }
      if (path.startsWith("/v1.0/") && (remaining || now() < until)) {
        if (remaining) remaining--;
        return fail(429);
      }
      const auth = tokens.get(
        /^Bearer (.+)$/.exec(req.headers.authorization ?? "")?.[1] ?? "",
      );
      if (!auth || now() >= auth.until) return fail(401);
      const route = path.match(/^\/v1\.0\/(?:me|users\/[^/]+)\/(.+)$/)?.[1];
      if (!route) return fail(404);
      const send =
        route === "sendMail" || /^messages\/[^/]+\/send$/.test(route);
      const schedule = route === "calendar/getSchedule";
      const required = send
        ? "Mail.Send"
        : schedule || route.startsWith("events")
          ? "Calendars"
          : "Mail";
      if (
        !auth.scopes.includes(send ? required : required + ".ReadWrite") &&
        !(
          !send &&
          (get || schedule) &&
          auth.scopes.includes(required + ".Read")
        )
      )
        return fail(403);

      if (post && (route === "messages" || route === "sendMail")) {
        const mime = Buffer.from(body, "base64");
        if (
          mime.toString("base64") !== body.replace(/\s/g, "") ||
          !/\r?\n\r?\n/.test(mime.toString())
        )
          return fail(400);
        const item = save(mime, send ? "sentitems" : "drafts");
        if (!send) return reply(201, item);
        deliver(item);
        return reply(202);
      }
      function deliver(item: Mail) {
        if (fault === "bounce")
          save(
            Buffer.from(
              [
                "From: postmaster@example.org",
                "To: " +
                  (item.from?.emailAddress.address ?? "sender@example.org"),
                "In-Reply-To: " + item.internetMessageId,
                "MIME-Version: 1.0",
                "Subject: Undeliverable: " + item.subject,
                "Content-Type: multipart/report; report-type=delivery-status; boundary=report",
                "",
                "--report",
                "Content-Type: text/plain",
                "",
                "Delivery failed.",
                "--report",
                "Content-Type: message/delivery-status",
                "",
                "Reporting-MTA: dns; example.org",
                "",
                "Final-Recipient: rfc822; " +
                  (item.toRecipients[0]?.emailAddress.address ??
                    "unknown@example.org"),
                "Action: failed",
                "Status: 5.1.1",
                "",
                "--report",
                "Content-Type: text/rfc822-headers",
                "",
                "Message-ID: " + item.internetMessageId,
                "To: " +
                  item.toRecipients
                    .map((r) => r.emailAddress.address)
                    .join(", "),
                "",
                "--report--",
                "",
              ].join("\r\n"),
            ),
            "inbox",
          );
      }
      const single = /^messages\/([^/]+)$/.exec(route);
      if (get && single) {
        const item = mail.get(single[1]);
        return item ? reply(200, item) : fail(404);
      }
      const action = /^messages\/([^/]+)\/(send|\$value)$/.exec(route);
      if (action) {
        const item = mail.get(action[1]);
        if (!item) return fail(404);
        if (get && action[2] === "$value") return reply(200, raw.get(item.id));
        if (!post || action[2] !== "send" || !item.isDraft) return fail(400);
        deliver(save(raw.get(item.id)!, "sentitems", item.id));
        return reply(202);
      }
      const list =
        /^(?:mailFolders\/(inbox|drafts|sentitems|junkemail)\/)?messages(\/delta)?$/i.exec(
          route,
        );
      if (get && list) {
        const folder = list[1]?.toLowerCase();
        const delta = !!list[2];
        if (delta && !folder) return fail(400);
        const filter = query.get("$filter");
        const match = /^receivedDateTime ge (\S+)$/.exec(filter ?? "");
        const since = match ? Date.parse(match[1]) : -Infinity;
        if (filter !== null && (!delta || !Number.isFinite(since))) return fail(400);
        const rows = delta
          ? changes.filter((c) => c.folder === folder && Date.parse(c.receivedDateTime) >= since).map((c) => c.item)
          : [...mail.values()].filter(
              (m) => !folder || m.parentFolderId === folder,
            );
        return page(rows, delta);
      }
      function page(rows: unknown[], delta: boolean) {
        const link = new URL("http://127.0.0.1:" + req.socket.localPort + path + url.search);
        link.searchParams.delete("$skiptoken");
        link.searchParams.delete("$deltatoken");
        if (delta && fault === "expired") {
          link.searchParams.set("$deltatoken", "");
          res.setHeader("Location", link.href);
          return fail(410);
        }
        const offset = Number(
          query.get("$skiptoken") ?? query.get("$deltatoken") ?? 0,
        );
        const top = Number(query.get("$top") ?? 10);
        if (
          !Number.isInteger(offset) ||
          offset < 0 ||
          offset > rows.length ||
          !Number.isInteger(top) ||
          top < 1 ||
          top > 100
        )
          return fail(400);
        const next = offset + top < rows.length;
        link.searchParams.set("$top", String(top));
        link.searchParams.set(
          next ? "$skiptoken" : "$deltatoken",
          String(Math.min(offset + top, rows.length)),
        );
        const result: any = { value: rows.slice(offset, offset + top) };
        if (next || delta)
          result[next ? "@odata.nextLink" : "@odata.deltaLink"] = link.href;
        if (delta && fault === "repeat") {
          delete result["@odata.deltaLink"];
          link.searchParams.delete("$deltatoken");
          link.searchParams.set("$skiptoken", String(offset));
          result["@odata.nextLink"] = link.href;
        }
        return reply(200, result);
      }
      const data = body ? JSON.parse(body) : {};
      if (post && schedule) {
        const start = when(data.startTime),
          end = when(data.endTime);
        const interval = Number(data.availabilityViewInterval ?? 30);
        if (
          !(end > start) ||
          !Number.isInteger(interval) ||
          interval < 5 ||
          interval > 1440 ||
          end - start > 62 * 86400000 ||
          !Array.isArray(data.schedules) ||
          data.schedules.length !== 1
        )
          return fail(400);
        const overlaps = (e: Meeting, a: number, b: number) =>
          when(e.start) < b && when(e.end) > a;
        const busy = [...events.values()]
          .filter((e) => overlaps(e, start, end))
          .map((e) => ({ ...e, status: "busy" }));
        let view = "";
        const step = interval * 60000;
        for (let t = start; t < end; t += step)
          view += busy.some((e) => overlaps(e, t, Math.min(t + step, end)))
            ? "2"
            : "0";
        return reply(200, {
          value: [
            {
              scheduleId: data.schedules[0],
              availabilityView: view,
              scheduleItems: busy,
            },
          ],
        });
      }
      const event = /^events\/([^/]+)(\/cancel)?$/.exec(route);
      const old = event && events.get(event[1]);
      if (event && !old) return fail(404);
      if (old && post && event?.[2]) {
        events.delete(old.id);
        return reply(202);
      }
      if (
        (post && route === "events") ||
        (old && method === "PATCH" && !event?.[2])
      ) {
        const item = {
          subject: "",
          ...old,
          ...data,
          id: old?.id ?? randomUUID(),
        };
        if (!(when(item.end) > when(item.start))) return fail(400);
        events.set(item.id, item);
        return reply(old ? 200 : 201, item);
      }
      return fail(404);
    } catch {
      return fail(400);
    }
  });
}
if (import.meta.main)
  fixture().listen(Number(process.env.PORT ?? 4318), "127.0.0.1");
