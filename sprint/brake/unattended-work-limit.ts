// MIT, Copyright (c) 2025 Paperclip AI
// From server/src/services/recovery/unattended-work-limit.ts @ ca47d5d2a1ac8631213c05156a1d066b5cb3b603
export const UNATTENDED_WORK_LIMITS = {
  shortWindowMs: 6 * 60 * 60_000,
  longWindowMs: 24 * 60 * 60_000,
  /** Runs Paperclip itself started to retry, continue or repair the task. */
  restarts: { short: 12, long: 24 },
  /** Every run without a person, including monitors, other agents and child tasks. */
  runs: { short: 40, long: 100 },
  /** Tokens of Paperclip's own restarts in the short window, once there are enough restarts to call it a pattern. */
  restartTokens: { short: 10_000_000, minRestarts: 4 },
  /** Cached input costs about a tenth of fresh input. */
  cachedTokenWeight: 0.1,
} as const;

export type UnattendedWork = {
  /** Whether the run about to start is one of Paperclip's own restarts. */
  isRestart: boolean;
  restartsShort: number;
  restartsLong: number;
  runsShort: number;
  runsLong: number;
  restartTokensShort: number;
  /** The limit that already stopped this task, when no person has acted since. */
  stoppedBy: UnattendedWorkLimitReached | null;
};

export type UnattendedWorkLimitReached = { limit: "restarts" | "runs" | "restart_tokens"; windowHours: number; runs: number; tokens: number };

export function decideUnattendedWorkLimit(work: UnattendedWork): UnattendedWorkLimitReached | null {
  if (work.stoppedBy) return work.stoppedBy;
  const limits = UNATTENDED_WORK_LIMITS;
  const short = limits.shortWindowMs / 3_600_000, long = limits.longWindowMs / 3_600_000;
  const tokens = work.restartTokensShort;
  if (work.isRestart) {
    if (work.restartsShort >= limits.restarts.short) return { limit: "restarts", windowHours: short, runs: work.restartsShort, tokens };
    if (work.restartsLong >= limits.restarts.long) return { limit: "restarts", windowHours: long, runs: work.restartsLong, tokens };
    if (work.restartsShort >= limits.restartTokens.minRestarts && tokens >= limits.restartTokens.short)
      return { limit: "restart_tokens", windowHours: short, runs: work.restartsShort, tokens };
  }
  if (work.runsShort >= limits.runs.short) return { limit: "runs", windowHours: short, runs: work.runsShort, tokens };
  if (work.runsLong >= limits.runs.long) return { limit: "runs", windowHours: long, runs: work.runsLong, tokens };
  return null;
}

export type Counters = { runs: number; restarts: number; steps: number; tokens: number; microUsd: number };
export type Usage = Pick<Counters, "steps" | "tokens" | "microUsd"> & { cachedTokens?: number };
export type History = { at: number; restart: boolean; tokens: number };
export type Task = {
  counts: Counters;
  limits?: Counters;
  stoppedBy: keyof Counters | "restart_tokens" | null;
  history: History[];
  pending: { runId: string; employeeKey: string; attended: boolean; restart: boolean; at: number; reviewed: boolean }[];
};

export function initialTask(): Task {
  return { counts: { runs: 0, restarts: 0, steps: 0, tokens: 0, microUsd: 0 },
    stoppedBy: null, history: [], pending: [] };
}

export function windowLimit(history: History[], now: number, isRestart: boolean) {
  const long = history.filter(h => h.at > now - UNATTENDED_WORK_LIMITS.longWindowMs);
  const recent = long.filter(h => h.at > now - UNATTENDED_WORK_LIMITS.shortWindowMs);
  const restarts = recent.filter(h => h.restart);
  return decideUnattendedWorkLimit({
    runsShort: recent.length, runsLong: long.length,
    restartsShort: restarts.length, restartsLong: long.filter(h => h.restart).length,
    restartTokensShort: restarts.reduce((sum, h) => sum + h.tokens, 0),
    isRestart, stoppedBy: null,
  });
}

export function check(task: Task, now: number, restart: boolean) {
  if (task.stoppedBy || !task.limits) return;
  for (const key of Object.keys(task.counts) as (keyof Counters)[]) {
    if (task.counts[key] >= task.limits[key]) {
      task.stoppedBy = key;
      return;
    }
  }
  task.stoppedBy = windowLimit(task.history, now, restart)?.limit ?? null;
}

export function account(task: Task, at: number, restart: boolean, usage: Usage) {
  for (const key of ["steps", "tokens", "microUsd"] as const) {
    const total = task.counts[key] + usage[key];
    if (!Number.isSafeInteger(total)) throw new RangeError("counter overflow");
    task.counts[key] = total;
  }
  const cached = usage.cachedTokens ?? 0;
  task.history = task.history.filter(h => h.at > at - UNATTENDED_WORK_LIMITS.longWindowMs);
  task.history.push({ at, restart, tokens: usage.tokens - cached + cached * UNATTENDED_WORK_LIMITS.cachedTokenWeight });
}
