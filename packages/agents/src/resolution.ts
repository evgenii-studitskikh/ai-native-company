import type { Repo } from "@anc/db";
import type { Action, ActionResolution } from "@anc/shared";
import { taskStatusWhenResumed } from "@anc/shared";
import type { ManagedAgentsAdapter } from "./adapter";

/**
 * Send a resolved mandatory action back to Managed Agents on the correct channel, then unblock the
 * owning task. Shared by the web API (operator resolves an action) so the worker's open stream
 * picks up the resumed session.
 *
 * The caller is responsible for first marking the action resolved in the DB (so this is only
 * invoked for a legitimately-open action exactly once).
 */
export async function applyActionResolution(
  adapter: ManagedAgentsAdapter,
  repo: Repo,
  action: Action,
  resolution: ActionResolution,
): Promise<void> {
  if (action.responseChannel === "budget") {
    await resolveBudgetAction(adapter, repo, action, resolution);
    return;
  }

  if (action.responseChannel === "tool_confirmation") {
    if (resolution.kind !== "approval") {
      throw new Error("tool_confirmation actions can only be resolved with an approval decision");
    }
    await adapter.sendToolConfirmation(
      action.sessionId,
      action.toolUseEventId,
      resolution.decision,
      action.threadId,
      resolution.denyMessage,
    );
  } else {
    await adapter.sendCustomToolResult(
      action.sessionId,
      action.toolUseEventId,
      customToolResultText(resolution),
      action.threadId,
    );
  }

  if (action.taskId) {
    await repo.setTaskStatus(action.taskId, taskStatusWhenResumed());
  }
}

/**
 * A budget-exceeded approval. On allow we double the ceiling and resume the (interrupted) session;
 * on deny we cancel the goal. The session was already interrupted by the budget governor.
 */
async function resolveBudgetAction(
  adapter: ManagedAgentsAdapter,
  repo: Repo,
  action: Action,
  resolution: ActionResolution,
): Promise<void> {
  const allowed = resolution.kind === "approval" && resolution.decision === "allow";
  if (allowed) {
    const budget = await repo.getBudget(action.goalId);
    if (budget) await repo.raiseCeiling(action.goalId, budget.ceilingUsd * 2);
    await repo.setGoalStatus(action.goalId, "in_progress");
    await adapter.sendUserMessage(
      action.sessionId,
      "The operator extended the budget. Continue working toward the outcome.",
    );
  } else {
    await repo.setGoalStatus(action.goalId, "cancelled");
  }
}

/** Render an operator resolution as the text the agent receives back from its custom tool. */
export function customToolResultText(resolution: ActionResolution): string {
  switch (resolution.kind) {
    case "approval":
      return resolution.decision === "allow"
        ? "APPROVED by operator. Proceed."
        : `DENIED by operator: ${resolution.denyMessage ?? "no reason given"}. Do not proceed; adjust your plan.`;
    case "input":
      return resolution.value;
    case "manual_task":
      return `Operator completed the requested action: ${resolution.note}`;
  }
}
