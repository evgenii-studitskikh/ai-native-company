import type { SetupResult } from "@anc/agents";
import type { Goal } from "@anc/shared";
import { createDeps, defaultBudgetUsd, type Deps } from "./deps";
import { runSession } from "./stream-consumer";

let cachedSetup: SetupResult | null = null;

/** Ensure the reusable environment + agents exist, once per process. */
async function ensureSetup(deps: Deps): Promise<SetupResult> {
  if (cachedSetup) return cachedSetup;
  cachedSetup = await deps.adapter.ensureSetup(deps.repo);
  return cachedSetup;
}

/**
 * Start work on one goal: create a session for the Owner, wire budget + records, then drive the
 * session to completion (stream-first kickoff is the `defineOutcome` call).
 */
export async function startGoal(deps: Deps, goal: Goal): Promise<void> {
  const setup = await ensureSetup(deps);

  const sessionId = await deps.adapter.createSession(
    setup.owner.anthropicAgentId,
    setup.environmentId,
    goal.directive,
  );

  await deps.repo.createSession({
    sessionId,
    goalId: goal.id,
    environmentId: setup.environmentId,
  });
  await deps.repo.setGoalSession(goal.id, sessionId);
  await deps.repo.initBudget(goal.id, defaultBudgetUsd());
  await deps.repo.setBudgetSession(goal.id, sessionId);
  await deps.repo.setGoalStatus(goal.id, "in_progress");

  await runSession(deps, { goalId: goal.id, sessionId }, async () => {
    // Stream-first kickoff: define the rubric-graded outcome once the stream is open.
    await deps.adapter.defineOutcome(sessionId, goal.directive, goal.rubric);
  });
}

/**
 * Re-attach to an already-running goal's session without re-kicking it off. Used to resume
 * streaming after a budget extension (which resumes the session via a user.message sent by the
 * web app) or after a worker restart.
 */
export async function resumeGoal(deps: Deps, goal: Goal): Promise<void> {
  if (!goal.sessionId) return;
  const session = await deps.repo.getSession(goal.sessionId);
  if (session?.status === "terminated") return;
  await runSession(deps, { goalId: goal.id, sessionId: goal.sessionId }, async () => {
    // No kickoff on resume — the work is already underway.
  });
}

export { createDeps };
