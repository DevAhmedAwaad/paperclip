import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { fixture } from "./server.ts";

const mime = Buffer.from(
  "Subject: North Mill ١٢ / 12\r\nContent-Type: text/plain; charset=UTF-8\r\n\r\nمرحبا، North Mill ١٢!",
); // needs a native reader
const body = mime.toString("base64");
async function setup(t: any) {
  let now = Date.now();
  const app = fixture(() => now).listen(0, "127.0.0.1");
  await once(app, "listening");
  t.after(() => {
    app.closeAllConnections();
    app.close();
  });
  const base = "http://127.0.0.1:" + (app.address() as any).port;
  async function token(form = "") {
    return (
      await (
        await fetch(base + "/tenant/oauth2/v2.0/token", {
          method: "POST",
          body: form,
        })
      ).json()
    ).access_token;
  }
  const key = await token();
  function call(
    route: string,
    payload?: any,
    fault = "",
    bearer = key,
    method = payload === undefined ? "GET" : "POST",
  ) {
    const url = route.startsWith(base + "/")
      ? route
      : base + (route.startsWith("/") ? route : "/v1.0/me/" + route);
    return fetch(url, {
      method,
      headers: {
        Authorization: "Bearer " + bearer,
        "X-Fault": fault,
        Prefer: 'IdType="ImmutableId"',
      },
      body: typeof payload === "string" ? payload : JSON.stringify(payload),
    });
  }
  return { call, token, advance: () => (now += 1000) };
}

console.log("Idle RSS bytes", process.memoryUsage().rss);
test.after(() => console.log("Peak KiB", process.resourceUsage().maxRSS));
test("draft MIME, immutable sent ID, exact mixed bytes and report", async (t) => {
  const { call } = await setup(t);
  const draft = await (await call("messages", body)).json();
  assert.equal(draft.isDraft, true);
  const send = "messages/" + draft.id + "/send";
  assert.equal((await call(send, "", "bounce")).status, 202);
  assert.equal((await call(send, "")).status, 400);
  const folder = async (name: string) =>
    (await (await call("mailFolders/" + name + "/messages")).json()).value;
  assert.deepEqual(await folder("drafts"), []);
  assert.equal((await folder("sentitems"))[0].id, draft.id);
  const raw = async (id: string) =>
    (await call("messages/" + id + "/$value")).text();
  assert.equal(await raw(draft.id), mime.toString());
  assert.match(await raw((await folder("inbox"))[0].id), /Status: 5.1.1/);
});
test("sendMail paging, incremental delta and repeated page", async (t) => {
  const { call } = await setup(t);
  const read = async (path: string, fault = "") =>
    await (await call(path, undefined, fault)).json();
  const path = "mailFolders/sentitems/messages/delta?$top=1";
  const cursor = (await read(path))["@odata.deltaLink"];
  for (let i = 0; i < 2; i++)
    assert.equal((await call("sendMail", body)).status, 202);
  const first = await read("messages?$top=1");
  const second = await read(first["@odata.nextLink"]);
  assert.notEqual(first.value[0].id, second.value[0].id);
  const repeated = await read(cursor, "repeat");
  const real = await read(repeated["@odata.nextLink"]);
  assert.deepEqual(real.value, repeated.value);
  const last = await read(real["@odata.nextLink"]);
  assert.deepEqual(last.value, second.value);
  assert.deepEqual((await read(last["@odata.deltaLink"])).value, []);
});
test("expiry, wrong token and missing scopes", async (t) => {
  const { call, token, advance } = await setup(t);
  const short = await token("scope=Mail.Read&expires_in=1");
  assert.equal((await call("messages", undefined, "", short)).status, 200);
  assert.equal((await call("sendMail", body, "", short)).status, 403);
  assert.equal((await call("messages", undefined, "", "bad")).status, 401);
  advance();
  assert.equal((await call("messages", undefined, "", short)).status, 401);
});
test("fault statuses, latency, cut boundaries and receipt list", async (t) => {
  const { call } = await setup(t);
  for (const code of [401, 403, 429, 500, 503]) {
    const r = await call("sendMail", body, String(code));
    assert.equal(r.status, code);
    assert.ok((await r.json()).error.code);
    if (code === 429) assert.equal(r.headers.get("Retry-After"), "5");
  }
  for (const fault of ["cut-before", "cut-after"])
    await assert.rejects(call("sendMail", body, fault));
  const start = performance.now();
  assert.equal(
    (await (await call("messages", undefined, "slow")).json()).value.length,
    1,
  );
  assert.ok(performance.now() - start >= 240);
  const entries = await (await call("/_requests")).json();
  assert.equal(entries.length, 10);
  assert.ok(entries.every((r: any) => Date.parse(r.time)));
  assert.deepEqual(
    entries.slice(6, 8).map((r: any) => r.accepted),
    [false, true],
  );
});
test("create, move, cancel and query free/busy", async (t) => {
  const { call } = await setup(t);
  const at = (hour: number) => ({
    dateTime: "2032-01-02T" + hour + ":00:00",
    timeZone: "UTC",
  });
  const view = async () =>
    (
      await (
        await call("calendar/getSchedule", {
          schedules: ["test@example.com"],
          startTime: at(10),
          endTime: at(12),
        })
      ).json()
    ).value[0].availabilityView;
  assert.equal(await view(), "0000");
  const event = await (
    await call("events", { start: at(10), end: at(11) })
  ).json();
  assert.equal(await view(), "2200");
  const path = "events/" + event.id;
  assert.equal(
    (await call(path, { start: at(11), end: at(12) }, "", undefined, "PATCH"))
      .status,
    200,
  );
  assert.equal(await view(), "0022");
  assert.equal((await call(path + "/cancel", {})).status, 202);
  assert.equal(await view(), "0000");
});
test("limits and malformed input", async (t) => {
  const { call } = await setup(t);
  assert.equal((await call("messages?$top=101")).status, 400);
  assert.equal((await call("sendMail", "!")).status, 400);
  assert.equal((await call("sendMail", "a".repeat(1048577))).status, 413);
});
test("a process kill discards fixture state and incomplete writes", async (t) => {
  const { spawn } = await import("node:child_process");
  const { createConnection } = await import("node:net");
  const { createServer } = await import("node:net");
  const probe = createServer().listen(0, "127.0.0.1");
  await once(probe, "listening");
  const port = (probe.address() as any).port;
  probe.close();
  await once(probe, "close");
  async function launch() {
    const child = spawn(process.execPath, ["server.ts"], {
      env: { ...process.env, PORT: String(port) },
    });
    t.after(() => {
      child.kill("SIGKILL");
    });
    for (let i = 0; i < 100; i++) {
      try {
        return {
          child,
          key: (
            await (
              await fetch("http://127.0.0.1:" + port + "/token", {
                method: "POST",
              })
            ).json()
          ).access_token,
        };
      } catch {
        await new Promise((r) => setTimeout(r, 30));
      }
    }
    throw Error("No listener");
  }
  const { child, key } = await launch();
  const socket = createConnection(port, "127.0.0.1");
  socket.on("error", () => {});
  await once(socket, "connect");
  socket.write(
    "POST /v1.0/me/sendMail HTTP/1.1\r\nHost: localhost\r\nAuthorization: Bearer " +
      key +
      "\r\nContent-Length: 1000\r\n\r\n" +
      body,
  );
  const base = "http://127.0.0.1:" + port;
  let receipts = [];
  for (let attempt = 0; attempt < 100; attempt++) {
    receipts = await (await fetch(base + "/_requests")).json();
    if (receipts.some((r: any) => r.path.endsWith("/sendMail"))) break;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.ok(
    receipts.some((r: any) => r.path.endsWith("/sendMail") && !r.accepted),
  );
  child.kill("SIGKILL");
  await once(child, "exit");
  socket.destroy();
  const fresh = await launch();
  const result = await fetch(base + "/v1.0/me/messages", {
    headers: { authorization: "Bearer " + fresh.key },
  });
  assert.deepEqual((await result.json()).value, []);
});

test("incoming MIME and delivery report retain sent identity through delta", async (t) => {
  const { call } = await setup(t);
  const inbox = "mailFolders/inbox/messages";
  const read = async (s: string) => (await call(s)).json();
  let cursor = (await read(inbox + "/delta"))["@odata.deltaLink"];
  const source =
    "From: Sam <sam@example.org>\r\nTo: Lee <lee@example.com>, b@example.org\r\nMessage-ID: <m@example.org>\r\nSubject: Info\r\n\r\nHi";
  assert.equal(
    (await call("sendMail", Buffer.from(source).toString("base64"), "bounce"))
      .status,
    202,
  );
  const [sent] = (await read("mailFolders/sentitems/messages")).value;
  assert.equal(sent.internetMessageId, "<m@example.org>");
  assert.equal(sent.toRecipients.length, 2);
  async function arrival() {
    const delta = await read(cursor);
    cursor = delta["@odata.deltaLink"];
    assert.equal(delta.value.length, 1);
    const item = delta.value[0];
    assert.deepEqual((await read(inbox)).value.at(-1), item);
    assert.ok(sent.conversationId);
    assert.equal(item.conversationId, sent.conversationId);
    return {
      item,
      raw: await (await call("messages/" + item.id + "/$value")).text(),
    };
  }
  const bounce = await arrival();
  assert.match(bounce.raw, /Final-Recipient: rfc822; lee@example.com/);
  assert.match(
    bounce.raw,
    /text\/rfc822-headers\r\n\r\nMessage-ID: <m@example.org>/,
  );
  const word = "مرحبا"; // needs a native reader
  for (const header of ["In-Reply-To", "References"]) {
    const reply =
      "From: Lee <lee@example.com>\r\nTo: sam@example.org\r\nDate: Wed, 30 Dec 2026 12:00:00 +0200\r\n" +
      header +
      ": <m@example.org>\r\nSubject: =?UTF-8?Q?Re=3A_?=\r\n =?UTF-8?B?" +
      Buffer.from(word).toString("base64") +
      "?=\r\n\r\nReply";
    assert.equal((await call("/_inbox", reply)).status, 201);
    const { item, raw } = await arrival();
    assert.equal(raw, reply);
    assert.equal(item.subject, "Re: " + word);
    assert.equal(item.from.emailAddress.address, "lee@example.com");
    assert.equal(item.receivedDateTime, "2026-12-30T10:00:00.000Z");
  }
});

test("junk is readable by id and isolated in list and delta", async t => {
  const { call } = await setup(t);
  const item = await (await call("/_junk", body)).json();
  assert.equal(item.parentFolderId, "junkemail");
  assert.deepEqual(await (await call("messages/" + item.id)).json(), item);
  for (const suffix of ["", "/delta"]) {
    for (const folder of ["junkemail", "inbox"]) {
      const page = await (await call("mailFolders/" + folder + "/messages" + suffix)).json();
      assert.deepEqual(page.value, folder === "junkemail" ? [item] : []);
    }
  }
  assert.equal((await call("messages/missing")).status, 404);
});

test("inclusive mail filter survives paging and expired delta restart", async t => {
  const { call } = await setup(t);
  for (const day of [1, 2, 3])
    await call("/_inbox", "Date: 0" + day + " May 2026 00:00:00 GMT\r\nSubject: دعوة\r\n\r\n");
  const path = "mailFolders/inbox/messages/delta?$top=1&$filter=receivedDateTime ge 2026-05-02T00:00:00Z";
  const first = await (await call(path)).json();
  assert.match(first.value[0].receivedDateTime, /^2026-05-02/);
  const last = await (await call(first["@odata.nextLink"])).json();
  assert.match(last.value[0].receivedDateTime, /^2026-05-03/);
  const gone = await call(last["@odata.deltaLink"], undefined, "expired");
  assert.equal(gone.status, 410);
  const restart = gone.headers.get("location")!;
  assert.equal(new URL(restart).searchParams.get("$deltatoken"), "");
  assert.deepEqual((await (await call(restart)).json()).value, first.value);
  assert.equal((await call(path + "bad")).status, 400);
});

test("limits persist across calls and time limits count down", async t => {
  const { call, advance } = await setup(t);
  for (const control of [{ requests: 2 }, { seconds: 2 }]) {
    assert.equal((await call("/_limit", control)).status, 204);
    for (const seconds of [2, 1]) {
      const r = await call("messages");
      assert.equal(r.status, 429);
      assert.equal(r.headers.get("retry-after"), String(control.seconds ? seconds : 5));
      advance();
    }
    assert.equal((await call("messages")).status, 200);
  }
});

const local = (hm: string) => ({ dateTime: "2027-03-14T" + hm + ":00", timeZone: "Eastern Standard Time" });
const guest = "guest@example.org";
const demo = {
  subject: "عرض الساعة ١:٣٠", transactionId: "demo", isOnlineMeeting: true,
  attendees: [{ emailAddress: { name: "منى", address: guest }, type: "required" }],
  start: local("01:30"), end: local("03:30"),
};
const range = "?startDateTime=2027-03-14T06:00:00Z&endDateTime=2027-03-14T08:00:00Z";

test("DST, multi-address occupancy, answers and calendar delta", async t => {
  const { call } = await setup(t);
  const json = async (path: string, data?: any) => (await call(path, data)).json();
  const delta = "calendarView/delta" + range;
  const cursor = (await json(delta))["@odata.deltaLink"];
  assert.equal((await call("events", { ...demo, start: local("02:30") })).status, 400);
  const item = await json("events", demo);
  assert.match(item.onlineMeeting.joinUrl, /^https:\/\/meeting\.invalid\//);
  assert.deepEqual(await json("events", demo), item);
  assert.deepEqual((await json("calendarView" + range)).value, [item]);
  assert.deepEqual((await json(cursor)).value, [item]);
  const view = async () => (await json("calendar/getSchedule", {
    schedules: [guest, "other@example.org"], startTime: local("01:00"), endTime: local("04:00"),
  })).value.map((v: any) => v.availabilityView);
  assert.deepEqual(await view(), ["0220", "0000"]);
  const path = "events/" + item.id;
  for (const response of ["accepted", "tentativelyAccepted", "declined", "tentativelyAccepted"]) {
    const proposedNewTime = response.startsWith("tent") ? { start: local("04:00"), end: local("05:00") } : undefined;
    const answer = await json("/_answer", { id: item.id, address: guest, response, proposedNewTime });
    const person = (await json(path)).attendees[0];
    assert.equal(person.status.response, response);
    assert.deepEqual(person.proposedNewTime, proposedNewTime);
    assert.equal(answer.message.parentFolderId, "inbox");
    assert.match(answer.message.subject, /عرض/);
    if (response === "declined") assert.equal((await view())[0], "0000");
  }
  assert.equal((await json("mailFolders/inbox/messages")).value.length, 4);
  await call(path + "/cancel", {});
  assert.ok((await json(cursor)).value.at(-1)["@removed"]);
  assert.equal((await call(path)).status, 404);
});

test("calendar write faults bracket acceptance for each operation", async t => {
  for (const fault of ["401", "403", "429", "slow", "cut-before", "cut-after"]) {
    for (const op of ["create", "patch", "cancel", "answer"]) {
      const { call } = await setup(t);
      const id = op === "create" ? "" : (await (await call("events", demo)).json()).id;
      const path = op === "create" ? "events" : op === "answer" ? "/_answer" :
        "events/" + id + (op === "cancel" ? "/cancel" : "");
      const data = op === "create" ? demo : op === "answer" ? { id, address: guest, response: "accepted" } : { subject: "غدا" };
      const start = Date.now();
      const request = call(path, data, fault, undefined, op === "patch" ? "PATCH" : "POST");
      if (fault.startsWith("cut")) await assert.rejects(request);
      else if (fault === "slow") {
        assert.ok((await request).ok);
        assert.ok(Date.now() - start >= 240);
      } else assert.equal((await request).status, Number(fault));
      const [e] = (await (await call("calendarView" + range)).json()).value;
      const applied = fault === "slow" || fault === "cut-after";
      assert.equal(op === "create" ? !!e : op === "cancel" ? !e :
        op === "patch" ? e.subject === "غدا" : !!e.attendees[0].status, applied);
    }
  }
});

test("outbound ledger counts accepted writes exactly once", async t => {
  const { call } = await setup(t);
  const sent = async () => (await call("/_sent")).json();
  await assert.rejects(call("events", demo, "cut-before"));
  assert.deepEqual(await sent(), []);
  await assert.rejects(call("events", demo, "cut-after"));
  const event = await (await call("events", demo)).json();
  const path = "events/" + event.id;
  await call(path, { subject: "تعديل" }, "", undefined, "PATCH");
  await call(path + "/cancel", {});
  const rows = await sent();
  assert.deepEqual(rows.map((r: any) => r.type), ["invitation", "change", "cancellation"]);
  assert.equal(rows[0].event.subject, demo.subject);
  assert.deepEqual(rows[0].recipients, [guest]);
});
