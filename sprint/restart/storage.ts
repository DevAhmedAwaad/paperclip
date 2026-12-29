import { DatabaseSync } from "node:sqlite";
import pg from "pg";

export type State = {
  goal: string;
  phase: "queued" | "waiting" | "review" | "approved" | "done" | "stopped";
  result?: string;
  actions: string[];
  paid: { requestId: string; microUsd: number }[];
};
export type Answer = [number, object];
type Row = { state?: State; replies: Record<string, Answer> };
type Update = (row: Row) => Answer;
export interface Store {
  atomic(key: string, change: Update): Promise<Answer>;
}

export function memory(): Store {
  const rows = new Map<string, Row>();
  return {
    async atomic(key, change) {
      const row = structuredClone(rows.get(key) ?? { replies: {} });
      const answer = change(row);
      rows.set(key, row);
      return answer;
    },
  };
}

export function local(file: string): Store {
  const db = new DatabaseSync(file);
  db.exec("CREATE TABLE IF NOT EXISTS tasks(id text primary key, body text)");
  const get = db.prepare("SELECT body FROM tasks WHERE id=?");
  const set = db.prepare("INSERT OR REPLACE INTO tasks VALUES (?,?)");
  return {
    async atomic(key, change) {
      db.exec("BEGIN IMMEDIATE");
      try {
        const raw = get.get(key);
        const row = raw ? JSON.parse(String(raw.body)) : { replies: {} };
        const answer = change(row);
        set.run(key, JSON.stringify(row));
        db.exec("COMMIT");
        return answer;
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
    },
  };
}

export async function postgres(connectionString: string): Promise<Store> {
  const pool = new pg.Pool({
    connectionString,
    connectionTimeoutMillis: 3000,
    statement_timeout: 5000,
  });
  await pool.query(
    "CREATE SCHEMA IF NOT EXISTS sprint_restart; CREATE TABLE IF NOT EXISTS sprint_restart.tasks(id text primary key, body jsonb NOT NULL)",
  );
  return {
    async atomic(key, change) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query(
          `INSERT INTO sprint_restart.tasks VALUES ($1,'{"replies":{}}') ON CONFLICT DO NOTHING`,
          [key],
        );
        const row = (
          await client.query(
            "SELECT body FROM sprint_restart.tasks WHERE id=$1 FOR UPDATE",
            [key],
          )
        ).rows[0].body;
        const answer = change(row);
        await client.query(
          "UPDATE sprint_restart.tasks SET body=$2 WHERE id=$1",
          [key, row],
        );
        await client.query("COMMIT");
        return answer;
      } catch (e) {
        await client.query("ROLLBACK");
        throw e;
      } finally {
        client.release();
      }
    },
  };
}
