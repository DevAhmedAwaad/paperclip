// MIT, Copyright (c) 2025 Paperclip AI
// From server/src/services/recovery/automatic-run-brake.ts @ ca47d5d2a1ac8631213c05156a1d066b5cb3b603

// The host classifies origin and status, replacing the heartbeat_runs join.
export const AUTOMATIC_RUN_BRAKE = {
  windowMs: 10 * 60_000,
  minCounted: 12,
  failureShare: 0.8,
  consecutiveProviderRefusals: 5,
  minOpenMs: 2 * 60_000,
  probeIntervalMs: 60_000,
  probeRunningBoundMs: 10 * 60_000,
  releaseIntervalMs: 60_000,
  releaseInitialRate: 2,
  releaseSteps: 6,
  rowLimit: 500,
} as const;

export type AutomaticRunBrakeState = "closed" | "open" | "half_open";


export type Signal = { at: number; status: "failed" | "succeeded" | "provider_refused" };
type Evidence = {
  counted: number;
  failedBeforeStarting: number;
  healthy: number;
  providerRefusalStreak: boolean;
};

export function evaluate(outcomes: Signal[]): Evidence {
  const failedBeforeStarting = outcomes.filter(entry => entry.status !== "succeeded").length;
  const streak = outcomes.slice(0, AUTOMATIC_RUN_BRAKE.consecutiveProviderRefusals);
  return {
    counted: outcomes.length,
    failedBeforeStarting,
    healthy: outcomes.length - failedBeforeStarting,
    providerRefusalStreak: streak.length === AUTOMATIC_RUN_BRAKE.consecutiveProviderRefusals
      && streak.every(entry => entry.status === "provider_refused"),
  };
}

function trips(evidence: Evidence) {
  return evidence.providerRefusalStreak || (evidence.counted >= AUTOMATIC_RUN_BRAKE.minCounted
    && evidence.failedBeforeStarting / evidence.counted >= AUTOMATIC_RUN_BRAKE.failureShare);
}

function rampStep(stateChangedAt: Date, now: Date) {
  return Math.max(0, Math.floor((now.getTime() - stateChangedAt.getTime()) / AUTOMATIC_RUN_BRAKE.releaseIntervalMs));
}


export type Brake = {
  state: AutomaticRunBrakeState;
  changedAt: number;
  since: number | null;
  probeRunId: string | null;
  next: number;
  step: number;
  starts: number;
  signals: Signal[];
  reason: Record<string, unknown>;
};

export function initialBrake(): Brake {
  return { state: "closed", changedAt: 0, since: null, probeRunId: null, next: 0,
    step: 0, starts: 0, signals: [], reason: {} };
}

const policy = AUTOMATIC_RUN_BRAKE;

export function refresh(row: Brake, now: number) {
  if (row.state !== "half_open") return;
  const step = rampStep(new Date(row.changedAt), new Date(now));
  if (step >= policy.releaseSteps) Object.assign(row, initialBrake());
  else if (step > row.step) {
    row.step = step;
    row.starts = 0;
  }
}

// Called within the same transaction as the task reservation and receipt.
export function reserveStart(row: Brake, runId: string, now: number): boolean {
  if (row.state === "open") {
    if (now < row.next) return false;
    row.probeRunId = runId;
    row.next = now + policy.probeRunningBoundMs;
  } else if (row.state === "half_open") {
    if (row.starts >= policy.releaseInitialRate * 2 ** row.step) return false;
    row.starts++;
  }
  return true;
}

export function settle(row: Brake, runId: string, signal: Signal) {
  const now = signal.at;
  if (row.state === "open") {
    if (row.probeRunId !== runId) return;
    row.probeRunId = null;
    if (signal.status === "succeeded") {
      row.state = "half_open";
      row.changedAt = now;
      row.next = 0;
    } else {
      row.next = now + policy.probeIntervalMs;
    }
    return;
  }
  row.signals = [signal, ...row.signals.filter(s => s.at >= now - policy.windowMs)].slice(0, policy.rowLimit);
  const evidence = evaluate(row.signals);
  if (trips(evidence)) {
    const numbers = { recentAutomaticRuns: evidence.counted, failedBeforeStarting: evidence.failedBeforeStarting };
    Object.assign(row, initialBrake(), {
      state: "open", changedAt: now, since: row.since ?? now, next: now + policy.minOpenMs,
      reason: { ...numbers, trigger: evidence.providerRefusalStreak ? "sandbox_refusals" : "failure_rate" },
    });
  }
}

type AutomaticRunBrakeSnapshot = {
  state: AutomaticRunBrakeState;
  pausedSince: Date | null;
  stateChangedAt: Date | null;
  reason: Record<string, unknown>;
  nextProbeAt: Date | null;
};

export function automaticWorkStatusText(snapshot: AutomaticRunBrakeSnapshot) {
  if (snapshot.state === "closed") return "Automatic work is running normally.";
  const since = (snapshot.pausedSince ?? snapshot.stateChangedAt)?.toISOString() ?? "recently";
  if (snapshot.state === "half_open") return `Automatic work is resuming gradually since ${snapshot.stateChangedAt?.toISOString() ?? since} because recent runs succeeded.`;
  const reason = snapshot.reason as { trigger?: string; recentAutomaticRuns?: number; failedBeforeStarting?: number };
  const because = reason.trigger === "sandbox_refusals"
    ? `the last ${AUTOMATIC_RUN_BRAKE.consecutiveProviderRefusals} automatic runs could not get a sandbox`
    : `${reason.failedBeforeStarting ?? 0} of ${reason.recentAutomaticRuns ?? 0} recent automatic runs failed`;
  const next = snapshot.nextProbeAt;
  return `Automatic work is paused for this company since ${since} because ${because}${next ? `, with the next try at ${next.toISOString()}` : ""}.`;
}
