import { computeCostUsd, isBudgetExceeded, type ModelUsage } from "@anc/shared";
import type { Deps } from "./deps";

/**
 * Tally one model request's usage against the goal's budget and, if the ceiling is now exceeded,
 * interrupt the session and raise a budget-extension APPROVAL. Anthropic does not enforce our USD
 * budget — this governor is the hard ceiling.
 *
 * Returns true if the budget tripped (so the caller knows the session was interrupted).
 */
export async function handleModelUsage(
  deps: Deps,
  goalId: string,
  sessionId: string,
  model: string,
  usage: ModelUsage,
): Promise<boolean> {
  const cost = computeCostUsd(model, usage);
  const budget = await deps.repo.addUsage(goalId, usage, cost);

  if (!isBudgetExceeded(budget.spentUsd, budget.ceilingUsd)) return false;

  // Already tripped and a pending budget action exists? Don't stack duplicates.
  const open = await deps.repo.listOpenActions();
  if (open.some((a) => a.goalId === goalId && a.responseChannel === "budget")) return true;

  await deps.adapter.interrupt(sessionId);
  await deps.repo.setGoalStatus(goalId, "blocked");
  await deps.repo.createAction({
    type: "APPROVAL",
    goalId,
    taskId: null,
    prompt:
      `Budget ceiling of $${budget.ceilingUsd.toFixed(2)} exceeded ` +
      `(spent $${budget.spentUsd.toFixed(2)}). Approve doubling the ceiling to continue?`,
    sessionId,
    threadId: null,
    responseChannel: "budget",
    toolUseEventId: "",
  });
  return true;
}
