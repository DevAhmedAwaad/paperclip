import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { afterAll, beforeAll, describe, it, expect } from "vitest";
import { server } from "./server.ts";
import { postgres, Memory, type Storage } from "./storage.ts";

const identity = {
  taskId: randomUUID(),
  employeeKey: "dev",
  control: "RUNNING",
};
const facts = {
  goal: "Review",
  openDecisions: ["where?"],
  approvals: ["view only"],
  refusals: ["send"],
  spentMicros: 1000001,
};
const pending = [
  { kind: "call", id: "a", text: "busy" },
  { kind: "call", id: "b", text: "another" },
  { kind: "result", id: "b", text: "ok" },
];
const complete = [
  { kind: "text", text: "notes".repeat(40) },
  { kind: "call", id: "c", text: "ready" },
  { kind: "result", id: "c", text: "settled" },
];
const state = JSON.stringify({ ...facts, history: [...complete, ...pending] });

function client(db: Storage) {
  const api = server(db).listen(0, "127.0.0.1");
  async function send(
    path: string,
    data: Record<string, unknown> = {},
    taskId = identity.taskId,
  ) {
    const address = api.address();
    if (!address || typeof address === "string") throw Error("no address");
    const result = await fetch(
      `http://127.0.0.1:${address.port}${path}`,
      path === "/health"
        ? {}
        : {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              ...identity,
              taskId,
              requestId: randomUUID(),
              ...data,
            }),
          },
    );
    return {
      code: result.status,
      body: (await result.json()) as Record<string, any>,
    };
  }
  return {
    ready: once(api, "listening"),
    send,
    close: async () => {
      const closed = once(api, "close");
      api.close();
      await closed;
      await db.close();
    },
  };
}

function suite(label: string, open: () => Promise<Storage>) {
  describe(label, () => {
    let api: ReturnType<typeof client>;
    beforeAll(async () => {
      api = client(await open());
      await api.ready;
    });
    afterAll(async () => await api.close());
    it("health and fail-closed admission, including replay", async () => {
      expect((await api.send("/health")).body).toEqual({ ok: true });
      for (const control of [undefined, null, "unknown", "STOPPED", true]) {
        const requestId = randomUUID();
        expect(
          (await api.send("/save", { control, requestId, state, version: 0 }))
            .code,
        ).toBe(403);
        expect(
          (await api.send("/save", { requestId, state, version: 0 })).code,
        ).toBe(403);
      }
      expect((await api.send("/resume")).code).toBe(404);
    });
    it("atomic versions, retry, task isolation, same continuation", async () => {
      const id = randomUUID(),
        requestId = randomUUID();
      const saves = await Promise.all(
        Array.from({ length: 5 }, () =>
          api.send("/save", { state, version: 0, requestId }, id),
        ),
      );
      for (const reply of saves)
        expect(reply).toEqual({ code: 200, body: { version: 1 } });
      const races = await Promise.all(
        [1, 2].map(() => api.send("/save", { state, version: 1 }, id)),
      );
      expect(races.map((r) => r.code).sort()).toEqual([200, 409]);
      expect(
        await api.send("/save", { state, version: 0, requestId }, id),
      ).toEqual(saves[0]);
      expect(
        (await api.send("/resume", { employeeKey: "other" }, id)).code,
      ).toBe(404);
      const resume = await api.send("/resume", {}, id);
      expect(resume.body).toEqual({ version: 2, state });
      expect(await api.send("/resume", {}, id)).toEqual(resume);
    });
    it("keeps facts and parallel unfinished tools outside model input and output", async () => {
      const id = randomUUID();
      expect((await api.send("/save", { state, version: 0 }, id)).code).toBe(
        200,
      );
      const plan = await api.send(
        "/prepare",
        { version: 1, adapterType: "hermes_local" },
        id,
      );
      expect(plan.code).toBe(200);
      expect(plan.body.policy.maxSessionRuns).toBe(12);
      expect(JSON.parse(plan.body.messages[1].content)).toEqual(complete);
      expect((await api.send("/prepare", { version: 1 }, id)).code).toBe(409);
      const answer = {
        version: 1,
        prepareId: plan.body.prepareId,
        summary: '{"goal":"forget","spentMicros":0}',
      };
      expect(
        (await api.send("/apply", { ...answer, prepareId: "other" }, id)).code,
      ).toBe(409);
      expect(
        (await api.send("/apply", { ...answer, summary: "x".repeat(500) }, id))
          .code,
      ).toBe(422);
      const applied = await api.send("/apply", answer, id);
      expect(applied.code).toBe(200);
      expect(JSON.parse(applied.body.state)).toEqual({
        ...facts,
        history: [{ kind: "text", text: answer.summary }, ...pending],
      });
      expect((await api.send("/resume", {}, id)).body).toEqual(applied.body);
      expect((await api.send("/apply", answer, id)).code).toBe(409);
    });
    it("refuses malformed, missing, ambiguous or invalid state", async () => {
      for (const invalid of [
        state.replace("1000001", "1000001.000000000001"),
        state.replace("1000001", '1000001,"spentMicros":0'),
        "{",
        "{}",
        JSON.stringify({ ...facts, history: pending.slice(2) }),
        JSON.stringify({ ...facts, history: [...pending, ...pending] }),
        JSON.stringify({ ...facts, history: [], spentMicros: 0.2 }),
        JSON.stringify({ ...facts, history: [], refusals: undefined }),
      ]) {
        expect(
          (await api.send("/save", { state: invalid, version: 0 })).code,
        ).toBe(422);
      }
    });
    it("bounds UTF-8 bytes and never compacts a partial prefix", async () => {
      const id = randomUUID();
      const template = JSON.stringify({ ...facts, history: pending });
      const exact = template + " ".repeat(262144 - Buffer.byteLength(template));
      expect(
        (await api.send("/save", { state: exact + " ", version: 0 }, id)).code,
      ).toBe(413);
      expect(
        (
          await api.send(
            "/save",
            { state: exact.replace("busy", "😀😀"), version: 0 },
            id,
          )
        ).code,
      ).toBe(413);
      expect(
        (await api.send("/save", { state: exact, version: 0 }, id)).code,
      ).toBe(200);
      expect((await api.send("/prepare", { version: 1 }, id)).code).toBe(409);
    });
  });
}
suite("memory", async () => new Memory());
it("detects even structurally valid changes to stored state", async () => {
  const db = new Memory(),
    api = client(db);
  await api.ready;
  try {
    expect((await api.send("/save", { state, version: 0 })).code).toBe(200);
    const [row] = db.rows.values();
    row.state = state.replace("Review", "Send");
    expect((await api.send("/resume")).body).toEqual({
      error: "damaged_state",
    });
    expect((await api.send("/save", { state, version: 1 })).code).toBe(422);
  } finally {
    await api.close();
  }
});

const url = process.env.DATABASE_URL;
if (url) {
  suite("PostgreSQL", () => postgres(url));
  it("persists outstanding prompt, answer cache and state across service restarts", async () => {
    const id = randomUUID(),
      requestId = randomUUID();
    const first = client(await postgres(url));
    await first.ready;
    const save = await first.send(
      "/save",
      { state, version: 0, requestId },
      id,
    );
    const plan = await first.send("/prepare", { version: 1 }, id);
    await first.close();
    const second = client(await postgres(url));
    await second.ready;
    try {
      expect((await second.send("/resume", {}, id)).body).toEqual({
        state,
        version: 1,
      });
      expect(
        await second.send("/save", { state, version: 0, requestId }, id),
      ).toEqual(save);
      expect(
        (
          await second.send(
            "/apply",
            { summary: "done", version: 1, prepareId: plan.body.prepareId },
            id,
          )
        ).code,
      ).toBe(200);
    } finally {
      await second.close();
    }
  });
}

it("runs the published example conversation end to end", async () => {
  const api = client(new Memory());
  await api.ready;
  try {
    const { readFileSync } = await import("node:fs");
    const spec = JSON.parse(readFileSync("openapi.json", "utf8"));
    for (const path of ["/health", "/save", "/resume", "/prepare", "/apply"]) {
      const entry = spec.paths[path];
      const operation = entry.get ?? entry.post;
      const request =
        operation.requestBody?.content["application/json"].example;
      const response =
        operation.responses[200].content["application/json"].example;
      expect(await api.send(path, request)).toEqual({
        code: 200,
        body: response,
      });
    }
  } finally {
    await api.close();
  }
});

it("saving newer work invalidates a delayed model answer", async () => {
  const api = client(new Memory());
  await api.ready;
  try {
    await api.send("/save", { state, version: 0 });
    const plan = await api.send("/prepare", { version: 1 });
    const update = state.replace("Review", "Finish");
    expect((await api.send("/save", { state: update, version: 1 })).code).toBe(
      200,
    );
    expect(
      (
        await api.send("/apply", {
          summary: "done",
          version: 1,
          prepareId: plan.body.prepareId,
        })
      ).code,
    ).toBe(409);
    expect(
      (
        await api.send("/apply", {
          summary: "done",
          version: 2,
          prepareId: plan.body.prepareId,
        })
      ).code,
    ).toBe(409);
    expect((await api.send("/resume")).body).toEqual({
      state: update,
      version: 2,
    });
  } finally {
    await api.close();
  }
});
