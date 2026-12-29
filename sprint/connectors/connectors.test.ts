import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import test, { type TestContext } from "node:test";
import { catalog } from "./catalog.js";
import { approvalHash, service } from "./service.js";
import { memory, postgres } from "./storage.js";

const fixtures: [string, string, string, object, object][] = [
  ["dataforseo", "dataforseo_get_account_info", "/v3/appendix/user_data",
    { status_code: 20000, tasks: [{ status_code: 20000, result: [{ money: { balance: 2.345678 } }] }] },
    { balance: 2345678 }],
  ["buttondown", "buttondown_list_newsletters", "/v1/newsletters",
    { count: 1, next: null, results: [{ id: "abc" }] }, { newsletters: [{ id: "abc" }] }],
  ["folk", "folk_get_current_user", "/v1/users/me",
    { data: { id: "usr_1", fullName: "Ada" } }, { user: { id: "usr_1" } }],
  ["eventbrite", "eventbrite_get_current_user", "/v3/users/me/",
    { id: 123, name: "Ada", emails: [] }, { id: 123 }],
  ["prospeo", "prospeo_get_account", "/account-information",
    { error: false, response: { remaining_credits: 5 } }, { remaining_credits: 5 }],
  ["capsule-crm", "capsule_crm_get_current_user", "/api/v2/users/current",
    { user: { id: 1, username: "example" } }, { user: { id: 1 } }],
  ["emailoctopus", "emailoctopus_list_lists", "/lists",
    { data: [{ id: "list" }], paging: { next: null } }, { lists: [{ id: "list" }], hasMore: false }],
  ["kit", "kit_get_account", "/v4/account",
    { user: { id: 4 }, account: { id: 4, name: "Example" } }, { account: { id: 4 } }],
];
const secret = "mock-secret-12345";
const request = (connector: string, action: string) => ({
  connector, action, secret, args: {}, requestId: randomUUID(),
  taskId: "task", employeeKey: "employee", control: "RUNNING",
});

async function listen(t: TestContext, server: Server) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  return (server.address() as AddressInfo).port;
}
async function post(port: number, input: object) {
  const response = await fetch("http://127.0.0.1:" + port + "/run", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(input),
  });
  const raw = await response.text();
  assert(!raw.includes(secret));
  return { status: response.status, body: JSON.parse(raw) };
}

for (const [connector, action, path, fixture, expected] of fixtures) {
  test(connector, async t => {
    let mode = "read";
    let calls = 0;
    let received = "";
    let credential = "";
    const gatewayPort = await listen(t, createServer((req, res) => {
      calls++;
      received = req.method + " " + req.url;
      credential = String(req.headers.authorization ?? req.headers["x-kit-api-key"] ?? req.headers["x-key"]);
      if (mode === "slow") return;
      if (mode === "large") return res.end(JSON.stringify("z".repeat(9000)));
      res.statusCode = mode === "read" ? 200 : Number(mode);
      res.end(JSON.stringify(mode === "read" ? fixture : { message: secret }));
    }));
    const port = await listen(t, service(memory(), { gatewayPort, timeoutMs: 200, maxBytes: 4096 }));
    await t.test("read", async () => {
      const input = request(connector, action);
      const reply = await post(port, input);
      assert.equal(received, "GET /" + connector + path);
      assert.equal(credential, connector === "kit" || connector === "prospeo" ? secret :
        connector === "dataforseo" ? "Basic " + secret :
        (connector === "buttondown" ? "Token " : "Bearer ") + secret);
      assert.partialDeepStrictEqual(reply, { status: 200, body: { result: expected } });
      assert.deepEqual(await post(port, input), reply);
      assert.equal(calls, 1);
    });
    await t.test("refused write", async () => {
      const write = catalog.get(connector)!.operations.find(op => op.risk !== "read");
      const input = request(connector, write?.name ?? connector + "_create");
      assert.deepEqual(await post(port, input), {
        status: 403, body: { error: write ? "APPROVAL_REQUIRED" : "ACTION_REFUSED" },
      });
      assert.equal(calls, 1);
    });
    for (const [scenario, status, error] of [
      ["401", 401, "SIGN_IN_FAILED"], ["429", 429, "RATE_LIMIT"],
      ["slow", 504, "TIMEOUT"], ["large", 502, "ANSWER_TOO_LARGE"],
    ] as const) {
      await t.test(scenario, async () => {
        mode = scenario;
        assert.deepEqual(await post(port, request(connector, action)), { status, body: { error } });
      });
    }
  });
}

test("approved write runs once, including concurrent retries and database restart", async t => {
  let calls = 0;
  const gatewayPort = await listen(t, createServer((req, res) => {
    calls++;
    assert.equal(req.method, "POST");
    assert.equal(req.url, "/kit/v4/tags");
    res.end(JSON.stringify({ tag: { id: 2, name: "abc", extra: secret, [secret]: "redact" } }));
  }));
  const db = process.env.DATABASE_URL;
  const store = db ? await postgres(db) : memory();
  t.after(() => store.close());
  const port = await listen(t, service(store, { gatewayPort }));
  const input = { ...request("kit", "kit_create_tag"), args: { name: "abc" } };
  const ok = { ...input, approval: { approved: true, hash: approvalHash(input) } };
  for (const bad of [{ args: { name: "changed" } }, { control: undefined }, { control: "STOPPED" }]) {
    const altered = { ...input, requestId: randomUUID() };
    const approval = { approved: true, hash: approvalHash(altered) };
    assert.equal((await post(port, { ...altered, approval, ...bad })).status, 403);
  }
  assert.equal(calls, 0);
  const results = await Promise.all(Array.from({ length: 5 }, () => post(port, ok)));
  assert.partialDeepStrictEqual(results[0], { status: 200, body: { result: { id: 2 } } });
  for (const result of results) assert.deepEqual(result, results[0]);
  for (const changed of [{taskId:"other"}, {employeeKey:"other"}]) {
    assert.deepEqual(await post(port, { ...ok, ...changed }), { status: 403, body: { error: "REQUEST_ID_CONFLICT" } });
  }
  if (db) {
    const reopened = await postgres(db);
    t.after(() => reopened.close());
    const replacement = await listen(t, service(reopened, {}));
    assert.deepEqual(await post(replacement, ok), results[0]);
  }
  assert.equal(calls, 1);
});

test("offline, oversize, invalid approval, redirect and stale decisions fail closed", async t => {
  const input = request("kit", "kit_get_account");
  const port = await listen(t, service(memory(), {}));
  assert.deepEqual(await post(port, input), { status: 503, body: { error: "STOPPED" } });
  assert.equal((await post(port, { ...input, args: { x: "z".repeat(300000) } })).status, 413);
  let hits = 0;
  const gatewayPort = await listen(t, createServer((req, res) => {
    hits++;
    res.writeHead(302, { Location: "/forbidden" }).end();
  }));
  const online = await listen(t, service(memory(), { gatewayPort }));
  const denied = { ...input, control: "STOPPED" };
  assert.equal((await post(online, denied)).status, 403);
  assert.equal((await post(online, input)).status, 403);
  const write = request("kit", "kit_create_tag");
  const bad = { ...write, approval: { approved: false, hash: approvalHash(write) } };
  assert.equal((await post(online, bad)).status, 403);
  assert.equal(hits, 0);
  assert.equal((await post(online, request("kit", "kit_get_account"))).status, 502);
  assert.equal(hits, 1);
});
