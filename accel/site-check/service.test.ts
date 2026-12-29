import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

test("auth, replay, conflict, limits, stop during wait and process recovery", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "jobs-"));
  let running = true,
    hits = 0,
    checks = 0;
  const server = createServer((req, res) => {
    if (req.url === "/target") hits++;
    else if (req.headers.authorization === "Bearer temporary") checks++;
    res.end(JSON.stringify({ state: running ? "running" : "stopped" }));
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = "http://127.0.0.1:" + server.address().port,
    key = "x".repeat(32);
  let child, url;
  async function launch() {
    child = spawn(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        `
    import {serve} from './service.ts'
    import {writeFileSync} from 'node:fs'
    const server=serve('/job',async(j,d,check)=>{
      writeFileSync(d+'/a','data')
      if(j.wait){await new Promise(r=>setTimeout(r,j.wait));await check();await fetch(process.env.CONTROL_URL+'/target')}
    },500)
    server.on('listening',()=>console.log(server.address().port))
   `,
      ],
      {
        env: {
          ...process.env,
          SERVICE_TOKEN: key,
          PORT: "0",
          OUTPUT_DIR: root,
          CONTROL_URL: base,
        },
        stdio: ["ignore", "pipe", "inherit"],
      },
    );
    url =
      "http://127.0.0.1:" +
      String((await once(child.stdout, "data"))[0]).trim();
  }
  t.after(() => {
    child?.kill();
    server.close();
    rmSync(root, { recursive: true, force: true, maxRetries: 3 });
  });
  await launch();
  const body = {
    taskId: "t",
    employeeKey: "e",
    requestId: crypto.randomUUID(),
  };
  const post = (extra = {}, auth = key) =>
    fetch(url + "/job", {
      method: "POST",
      headers: { Authorization: "Bearer " + auth, "X-Run-Token": "temporary" },
      body: JSON.stringify({ ...body, ...extra }),
    });
  assert.equal((await fetch(url + "/health")).status, 200);
  assert.equal((await post({}, "bad")).status, 401);
  const a = await (await post()).json();
  assert.equal(a.state, "done");
  assert.deepEqual(await (await post()).json(), a);
  assert.equal((await post({ x: 1 })).status, 409);
  assert.equal((await post({ x: "a".repeat(12 * 1024 * 1024) })).status, 413);
  const waitForCheck = async (n) => {
    for (let i = 0; i < 100 && checks === n; i++) await sleep(5);
    assert.ok(checks > n);
  };
  let n = checks;
  const stopped = post({ wait: 200, requestId: crypto.randomUUID() });
  await waitForCheck(n);
  await sleep(40);
  running = false;
  assert.equal((await (await stopped).json()).state, "stopped");
  running = true;
  assert.match(
    (await (await post({ wait: 600, requestId: crypto.randomUUID() })).json())
      .reason,
    /TIME/,
  );
  assert.equal(hits, 0);
  const job = { wait: 400, requestId: crypto.randomUUID() };
  n = checks;
  const killed = post(job).catch(() => null);
  await waitForCheck(n);
  await sleep(40);
  child.kill("SIGKILL");
  await once(child, "exit");
  await killed;
  await launch();
  assert.match((await (await post(job)).json()).reason, /INTERRUPTED/);
  assert.ok(!readdirSync(root).some((x) => x.endsWith(".tmp")));
  assert.equal(hits, 0);
});
