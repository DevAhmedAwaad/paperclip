import { writeFileSync } from "node:fs";
import { z } from "zod";
import { routes, checkpoint, execute } from "./service.ts";
import { Memory } from "./storage.ts";

const exampleState = {
  goal: "Review campaign",
  openDecisions: ["Which audience?"],
  approvals: ["Read draft"],
  refusals: ["Send campaign"],
  spentMicros: 245,
  history: [
    {
      kind: "text",
      text: "Reviewed the complete draft and noted that it still needs a selected audience.",
    },
    { kind: "call", id: "a", text: "Check wording" },
  ],
};
const inputs = {
  "/save": { version: 0, state: JSON.stringify(exampleState) },
  "/resume": {},
  "/prepare": { version: 1 },
  "/apply": { version: 1, prepareId: "prepare", summary: "Draft reviewed." },
};
const store = new Memory();
function schema(type: z.ZodType) {
  const { $schema, ...shape } = z.toJSONSchema(type);
  return shape;
}
const version = z.int().positive();
const state = z
  .string()
  .meta({
    contentMediaType: "application/json",
    contentSchema: { $ref: "#/components/schemas/Checkpoint" },
    description: "At most 262144 UTF-8 bytes.",
  });
const output = {
  "/save": z.object({ version }),
  "/resume": z.object({ version, state }),
  "/prepare": z.object({
    version,
    prepareId: z.string(),
    messages: z.array(
      z.object({ role: z.enum(["user", "system"]), content: z.string() }),
    ),
    policy: z.object({
      enabled: z.boolean(),
      maxSessionRuns: z.number(),
      maxRawInputTokens: z.number(),
      maxSessionAgeHours: z.number(),
    }),
  }),
  "/apply": z.object({ version, state }),
};
function response(type: z.ZodType, example: unknown) {
  return {
    description: "OK",
    content: { "application/json": { schema: schema(type), example } },
  };
}
const paths: Record<string, unknown> = {
  "/health": {
    get: {
      operationId: "health",
      responses: {
        200: response(z.object({ ok: z.literal(true) }), { ok: true }),
      },
    },
  },
};
for (const path of Object.keys(inputs) as (keyof typeof inputs)[]) {
  const operationId = path.slice(1);
  const example = {
    taskId: "campaign",
    employeeKey: "editor",
    requestId: operationId,
    control: "RUNNING",
    ...inputs[path],
  };
  const result = await execute(store, path, example);
  if (result.status !== 200) throw Error(path);
  const responses: Record<string, unknown> = {
    200: response(output[path], output[path].parse(result.body)),
  };
  for (const [code, description] of Object.entries({
    400: "Invalid request",
    403: "STOPPED",
    404: "No state",
    409: "Stale version, pending request, wrong preparation or no complete history",
    413: "Size exceeded",
    415: "Requires application/json from the local application",
    422: "Damaged, invalid or non-shrinking state",
    503: "STOPPED",
  })) {
    responses[code] = {
      description,
      content: {
        "application/json": { schema: schema(z.object({ error: z.string() })) },
      },
    };
  }
  const body = path === "/save" ? routes[path].extend({ state }) : routes[path];
  paths[path] = {
    post: {
      operationId,
      requestBody: {
        required: true,
        content: { "application/json": { schema: schema(body), example } },
      },
      responses,
    },
  };
}
writeFileSync(
  "openapi.json",
  JSON.stringify(
    {
      openapi: "3.1.0",
      info: { title: "Task context", version: "1.0.0" },
      servers: [{ url: "http://127.0.0.1:4312" }],
      components: { schemas: { Checkpoint: schema(checkpoint) } },
      paths,
    },
    null,
    2,
  ) + "\n",
);
