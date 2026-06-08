/**
 * Pure control-plane logic. No I/O — every function here is deterministic and unit-tested.
 * This is the heart of the spine: how raw Managed Agents signals become mandatory actions,
 * when a session is truly finished, when budget is blown, and which records to advance.
 */

import type { ActionStatus, ActionType, GoalStatus, TaskStatus } from "./domain";
import type { OutcomeResult } from "./events";

/**
 * The custom tools our agents are given to escalate to the human. These names are the contract
 * between the agent definitions (packages/agents) and the orchestrator (apps/worker).
 */
export const CUSTOM_TOOLS = {
  /** "I need a credential / a value" → INPUT. */
  requestCredential: "request_credential",
  /** "Go do X in the real world, then mark done" → MANUAL_TASK. */
  requestHumanAction: "request_human_action",
  /** "Approve this spend/deploy" → APPROVAL (custom-tool channel). */
  requestApproval: "request_approval",
} as const;

export type CustomToolName = (typeof CUSTOM_TOOLS)[keyof typeof CUSTOM_TOOLS];

/** Map a custom-tool invocation to the mandatory-action type it raises. */
export function actionTypeForCustomTool(toolName: string): ActionType | null {
  switch (toolName) {
    case CUSTOM_TOOLS.requestCredential:
      return "INPUT";
    case CUSTOM_TOOLS.requestHumanAction:
      return "MANUAL_TASK";
    case CUSTOM_TOOLS.requestApproval:
      return "APPROVAL";
    default:
      return null;
  }
}

/**
 * Whether a `session.status_idle` is terminal. The session goes idle transiently while it waits
 * on the operator (a tool confirmation or custom-tool result); only a non-`requires_action`
 * stop reason means the session is actually done for this turn.
 */
export function isTerminalIdle(stopReasonType: string | undefined): boolean {
  return stopReasonType !== undefined && stopReasonType !== "requires_action";
}

/** Action state machine: only an `open` action may be resolved or expired. */
export function canTransitionAction(from: ActionStatus, to: ActionStatus): boolean {
  if (from === "open" && (to === "resolved" || to === "expired")) return true;
  return false;
}

/** Budget governor predicate. Strictly-greater so a goal can spend exactly up to its ceiling. */
export function isBudgetExceeded(spentUsd: number, ceilingUsd: number): boolean {
  return spentUsd > ceilingUsd;
}

/**
 * Dedup gate for event ingestion. The `events` table also enforces uniqueness on the Anthropic
 * event id, but classifying here keeps the consumer logic pure and testable.
 */
export function shouldIngestEvent(seen: ReadonlySet<string>, anthropicEventId: string): boolean {
  return !seen.has(anthropicEventId);
}

/** Map an outcome grading result to the goal status it should drive. */
export function goalStatusForOutcome(result: OutcomeResult): GoalStatus {
  switch (result) {
    case "satisfied":
      return "satisfied";
    case "failed":
      return "failed";
    case "needs_revision":
      return "in_progress";
    case "max_iterations_reached":
    case "interrupted":
      return "blocked";
    default:
      return "in_progress";
  }
}

/**
 * When an action blocks work, the owning task is BLOCKED; resolving it returns the task to RUNNING
 * so the dashboard reflects reality. These helpers centralize those transitions.
 */
export function taskStatusWhenBlocked(): TaskStatus {
  return "blocked";
}

export function taskStatusWhenResumed(): TaskStatus {
  return "running";
}
