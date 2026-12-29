import { Pool } from "pg";
import { initialBrake, type Brake } from "./automatic-run-brake.ts";
import { initialTask, type Task } from "./unattended-work-limit.ts";

export type Answer = { code: number; body: Record<string, unknown> };
type Change = (brake: Brake, task: Task, now: number) => Answer;
export interface Store {
  transact(taskId: string, requestId: string, change: Change): Promise<Answer>;
  close(): Promise<void>;
}

export function memory(clock = Date.now): Store {
  const answers = new Map<string, Answer>();
  const tasks = new Map<string, Task>();
  let brake = initialBrake();
  return {
    async transact(taskId, requestId, change) {
      if (answers.has(requestId)) return structuredClone(answers.get(requestId)!);
      const next = structuredClone(brake);
      const task = structuredClone(tasks.get(taskId) ?? initialTask());
      const answer = change(next, task, clock());
      brake = next;
      tasks.set(taskId, task);
      answers.set(requestId, structuredClone(answer));
      return answer;
    },
    async close() {},
  };
}

export async function postgres(connectionString: string, company: string): Promise<Store> {
  const pool = new Pool({ connectionString, connectionTimeoutMillis: 3000, statement_timeout: 5000 });
  pool.on("error", () => console.error("Brake storage connection lost"));
  await pool.query(`
    CREATE SCHEMA IF NOT EXISTS sprint_brake;
    CREATE TABLE IF NOT EXISTS sprint_brake.company (id text PRIMARY KEY, brake jsonb NOT NULL);
    CREATE TABLE IF NOT EXISTS sprint_brake.tasks (
      company text, id text, task jsonb NOT NULL, PRIMARY KEY(company,id));
    CREATE TABLE IF NOT EXISTS sprint_brake.responses (
      company text, id text, answer jsonb NOT NULL, PRIMARY KEY(company,id))`);
  await pool.query("INSERT INTO sprint_brake.company VALUES ($1,$2) ON CONFLICT DO NOTHING", [company, initialBrake()]);
  return {
    async transact(taskId, requestId, change) {
      const db = await pool.connect();
      try {
        await db.query("BEGIN");
        // One lock orders admissions and accounting, including across processes.
        const { rows: [row] } = await db.query(
          "SELECT brake FROM sprint_brake.company WHERE id=$1 FOR UPDATE", [company]);
        const { rows: [prior] } = await db.query(
          "SELECT answer FROM sprint_brake.responses WHERE company=$1 AND id=$2", [company, requestId]);
        if (prior) {
          await db.query("COMMIT");
          return prior.answer;
        }
        const { rows: [entry] } = await db.query(
          "SELECT task FROM sprint_brake.tasks WHERE company=$1 AND id=$2", [company, taskId]);
        const task = entry?.task ?? initialTask();
        const { rows: [time] } = await db.query("SELECT clock_timestamp() AS now");
        const answer = change(row.brake, task, time.now.getTime());
        await db.query("UPDATE sprint_brake.company SET brake=$2 WHERE id=$1", [company, row.brake]);
        await db.query(`INSERT INTO sprint_brake.tasks VALUES ($1,$2,$3)
          ON CONFLICT(company,id) DO UPDATE SET task=excluded.task`, [company, taskId, task]);
        await db.query("INSERT INTO sprint_brake.responses VALUES ($1,$2,$3)", [company, requestId, answer]);
        await db.query("COMMIT");
        return answer;
      } catch (error) {
        await db.query("ROLLBACK");
        throw error;
      } finally {
        db.release();
      }
    },
    close: () => pool.end(),
  };
}
