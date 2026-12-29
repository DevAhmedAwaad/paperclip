import { Pool } from "pg";

export type Reply = { status: number; body: object };
type RecordReply = Reply & { owner: string };
type Work = () => Promise<RecordReply>;
export interface Store {
  once(id: string, owner: string, work: Work): Promise<RecordReply>;
  close(): Promise<void>;
}

export function memory(): Store {
  const answers = new Map<string, Promise<RecordReply>>();
  return {
    once(id, owner, work) {
      if (!answers.has(id)) answers.set(id, Promise.resolve().then(work));
      return answers.get(id)!;
    },
    async close() {},
  };
}

// Reserve durably BEFORE I/O. A crash after dispatch can never cause a second
// dispatch. The application reconciles the uncertain result with its audit.
export async function postgres(connectionString: string): Promise<Store> {
  const pool = new Pool({ connectionString, connectionTimeoutMillis: 10000, statement_timeout: 10000 });
  await pool.query(`
    CREATE SCHEMA IF NOT EXISTS sprint_connectors;
    CREATE TABLE IF NOT EXISTS sprint_connectors.answers (
      id text PRIMARY KEY, answer json NOT NULL
    )
  `);
  return {
    async once(id, owner, work) {
      const client = await pool.connect();
      try {
        await client.query("SELECT pg_advisory_lock(hashtextextended($1, 4314))", [id]);
        const pending = { owner, status: 503, body: { error: "STOPPED_OUTCOME_UNKNOWN" } };
        const claim = await client.query(
          "INSERT INTO sprint_connectors.answers VALUES ($1,$2) ON CONFLICT DO NOTHING",
          [id, pending],
        );
        if (!claim.rowCount) {
          const result = await client.query("SELECT answer FROM sprint_connectors.answers WHERE id=$1", [id]);
          return result.rows[0].answer;
        }
        const answer = await work();
        await client.query("UPDATE sprint_connectors.answers SET answer=$2 WHERE id=$1", [id, answer]);
        return answer;
      } finally {
        try {
          await client.query("SELECT pg_advisory_unlock(hashtextextended($1, 4314))", [id]);
          client.release();
        } catch {
          client.release(true);
        }
      }
    },
    close: () => pool.end(),
  };
}
