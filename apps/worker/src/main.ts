import { migrate } from "@anc/db";
import { createDeps } from "./deps";
import { resumeGoal, startGoal } from "./orchestrator";

/**
 * The worker is the company's heartbeat. It uses Postgres as the work queue: the web app turns a
 * directive into a `pending` goal, and this loop picks it up, drives it to completion, and
 * re-attaches to in-progress goals after a budget extension or restart.
 */
async function main(): Promise<void> {
  const intervalMs = Number(process.env.OWNER_TICK_INTERVAL_MS ?? 30000) || 30000;
  const deps = createDeps();

  console.log("[worker] applying migrations…");
  await migrate();
  console.log("[worker] up. polling for goals every", intervalMs, "ms");

  // Goals currently being driven by this process — guards against double-driving.
  const running = new Set<string>();

  const drive = (goalId: string, fn: () => Promise<void>): void => {
    running.add(goalId);
    fn()
      .catch((err) => console.error(`[worker] goal ${goalId} failed:`, err))
      .finally(() => running.delete(goalId));
  };

  const tick = async (): Promise<void> => {
    const goals = await deps.repo.listGoals();
    for (const goal of goals) {
      if (running.has(goal.id)) continue;
      if (goal.status === "pending") {
        console.log(`[worker] starting goal ${goal.id}: ${goal.directive}`);
        drive(goal.id, () => startGoal(deps, goal));
      } else if (goal.status === "in_progress" && goal.sessionId) {
        // Re-attach to a goal that's progressing but not currently streamed here.
        drive(goal.id, () => resumeGoal(deps, goal));
      }
    }
  };

  await tick().catch((err) => console.error("[worker] initial tick failed:", err));
  setInterval(() => {
    void tick().catch((err) => console.error("[worker] tick failed:", err));
  }, intervalMs);
}

main().catch((err) => {
  console.error("[worker] fatal:", err);
  process.exit(1);
});
