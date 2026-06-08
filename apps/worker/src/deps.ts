import { ManagedAgentsAdapter } from "@anc/agents";
import { Repo } from "@anc/db";

/** Everything the orchestration code needs, injected so handlers stay testable. */
export interface Deps {
  repo: Repo;
  adapter: ManagedAgentsAdapter;
}

export function createDeps(): Deps {
  return { repo: new Repo(), adapter: new ManagedAgentsAdapter() };
}

/** Default per-goal USD budget ceiling (Balanced posture). */
export function defaultBudgetUsd(): number {
  const raw = process.env.DEFAULT_GOAL_BUDGET_USD;
  const n = raw ? Number(raw) : NaN;
  return Number.isFinite(n) && n > 0 ? n : 5;
}
