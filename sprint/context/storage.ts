import { Pool } from "pg";

export type Row = {
  version: number;
  state: string;
  pending: string | null;
  checksum: string;
};
export type Answer = { status: number; body: Record<string, unknown> };
type Action = (row?: Row) => Promise<{ next?: Row; answer: Answer }>;
export interface Storage {
  once(scope: string, id: string, action: Action): Promise<Answer>;
  close(): Promise<void>;
}

export class Memory implements Storage {
  rows = new Map<string, Row>();
  private answers = new Map<string, Answer>();
  private tail: Promise<void> = Promise.resolve();
  async close() {}
  once(scope: string, id: string, action: Action) {
    const work = this.tail.then(async () => {
      const key = JSON.stringify([scope, id]);
      const prior = this.answers.get(key);
      if (prior) return prior;
      const { next, answer } = await action(this.rows.get(scope));
      if (next) this.rows.set(scope, next);
      this.answers.set(key, answer);
      return answer;
    });
    this.tail = work.then(
      () => {},
      () => {},
    );
    return work;
  }
}

export async function postgres(connectionString: string): Promise<Storage> {
  const pool = new Pool({ connectionString, connectionTimeoutMillis: 5000 });
  pool.on("error", () => console.error("Context database disconnected"));
  await pool.query(`
    CREATE SCHEMA IF NOT EXISTS sprint_context;
    CREATE TABLE IF NOT EXISTS sprint_context.states (
      scope text PRIMARY KEY, version integer NOT NULL, state text NOT NULL CHECK(octet_length(state)<=262144),
      pending text, checksum text NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sprint_context.answers (
      scope text, id text, answer text NOT NULL, PRIMARY KEY(scope,id)
    );
  `);
  return {
    close: () => pool.end(),
    async once(scope, id, action) {
      const db = await pool.connect();
      try {
        await db.query("BEGIN");
        // Serialize absent rows too, including the first save.
        await db.query(
          "SELECT pg_advisory_xact_lock(hashtextextended($1,4312))",
          [scope],
        );
        const prior = await db.query(
          "SELECT answer FROM sprint_context.answers WHERE scope=$1 AND id=$2",
          [scope, id],
        );
        if (prior.rows.length) {
          const result = JSON.parse(prior.rows[0].answer);
          await db.query("COMMIT");
          return result;
        }
        const row = await db.query<Row>(
          "SELECT version,state,pending,checksum FROM sprint_context.states WHERE scope=$1",
          [scope],
        );
        const { next, answer } = await action(row.rows[0]);
        if (next)
          await db.query(
            `INSERT INTO sprint_context.states(scope,version,state,pending,checksum)
          VALUES($1,$2,$3,$4,$5) ON CONFLICT(scope) DO UPDATE SET
          version=EXCLUDED.version,state=EXCLUDED.state,pending=EXCLUDED.pending,checksum=EXCLUDED.checksum`,
            [scope, next.version, next.state, next.pending, next.checksum],
          );
        await db.query(
          "INSERT INTO sprint_context.answers(scope,id,answer) VALUES($1,$2,$3)",
          [scope, id, JSON.stringify(answer)],
        );
        await db.query("COMMIT");
        return answer;
      } catch (error) {
        await db.query("ROLLBACK");
        throw error;
      } finally {
        db.release();
      }
    },
  };
}
