/**
 * Domain vocabulary for the AI-native company control plane.
 *
 * These are *our* records. They reference Anthropic Managed Agents resources by their
 * Anthropic-assigned IDs (agent ids, session ids, thread ids, event ids), but the lifecycle and
 * source of truth live here, in Postgres.
 */

// --- Status enums (string-literal unions + runtime const arrays) ---

export const GOAL_STATUSES = [
  "pending",
  "in_progress",
  "blocked",
  "satisfied",
  "failed",
  "cancelled",
] as const;
export type GoalStatus = (typeof GOAL_STATUSES)[number];

export const TASK_STATUSES = ["queued", "running", "blocked", "done", "failed"] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

/**
 * The three kinds of mandatory action the company can raise to the operator.
 * - APPROVAL: a gated side effect (spend/deploy/external) the operator must allow or deny.
 * - INPUT: the agent needs a value (a credential, a decision between options).
 * - MANUAL_TASK: something the agent physically cannot do; the operator does it, then marks done.
 */
export const ACTION_TYPES = ["APPROVAL", "INPUT", "MANUAL_TASK"] as const;
export type ActionType = (typeof ACTION_TYPES)[number];

export const ACTION_STATUSES = ["open", "resolved", "expired"] as const;
export type ActionStatus = (typeof ACTION_STATUSES)[number];

/** Mirrors the Managed Agents session lifecycle. */
export const SESSION_STATUSES = [
  "scheduled",
  "running",
  "idle",
  "rescheduling",
  "terminated",
] as const;
export type SessionStatus = (typeof SESSION_STATUSES)[number];

// --- IDs (lightweight nominal typing) ---

export type GoalId = string;
export type TaskId = string;
export type ActionId = string;
export type MessageId = string;

// --- Core entities ---

export interface Message {
  id: MessageId;
  /** "operator" for human input; "owner" for the Owner agent's replies. */
  role: "operator" | "owner";
  content: string;
  goalId: GoalId | null;
  createdAt: string;
}

export interface Goal {
  id: GoalId;
  /** Plain-language directive that produced this goal. */
  directive: string;
  /** Gradeable rubric handed to the Managed Agents outcome. */
  rubric: string;
  status: GoalStatus;
  /** Anthropic session id driving this goal (null until the session is created). */
  sessionId: string | null;
  /** Anthropic outcome id once an outcome is defined. */
  outcomeId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Task {
  id: TaskId;
  goalId: GoalId;
  title: string;
  status: TaskStatus;
  /** Managed Agents thread id of the (sub)agent doing this task, if any. */
  threadId: string | null;
  /** Parent task for the tree; null for top-level tasks. */
  parentTaskId: TaskId | null;
  createdAt: string;
  updatedAt: string;
}

/**
 * One item in the mandatory-action inbox. The originating session is BLOCKED on the operator
 * until this is resolved, at which point the orchestrator sends the appropriate event back to
 * Managed Agents (`user.tool_confirmation` for APPROVAL, `user.custom_tool_result` for INPUT /
 * MANUAL_TASK) and the session resumes.
 */
export interface Action {
  id: ActionId;
  type: ActionType;
  status: ActionStatus;
  goalId: GoalId;
  taskId: TaskId | null;
  /** Human-readable prompt rendered in the dashboard inbox. */
  prompt: string;
  sessionId: string;
  threadId: string | null;
  /**
   * How the orchestrator must reply when this action is resolved:
   * - "tool_confirmation": an `always_ask` built-in/MCP tool (APPROVAL) → `user.tool_confirmation`.
   * - "custom_tool": a custom tool the agent called (INPUT / MANUAL_TASK, or a `request_approval`
   *   custom tool) → `user.custom_tool_result`.
   * - "budget": an out-of-band budget-ceiling approval (no agent tool to reply to) → on allow we
   *   raise the ceiling and resume with a `user.message`; on deny we cancel the goal.
   */
  responseChannel: "tool_confirmation" | "custom_tool" | "budget";
  /**
   * The Managed Agents event id to respond against. For "tool_confirmation" this is the
   * `agent.tool_use` event id; for "custom_tool" it is the `agent.custom_tool_use` event id.
   * Empty for "budget" actions (there is no originating tool call).
   */
  toolUseEventId: string;
  /** For INPUT, structured options the agent offered (if any). */
  options: string[] | null;
  /** How the operator resolved it. */
  resolution: ActionResolution | null;
  createdAt: string;
  resolvedAt: string | null;
}

/** APPROVAL resolves to allow/deny; INPUT/MANUAL_TASK resolve to a value/confirmation. */
export type ActionResolution =
  | { kind: "approval"; decision: "allow" | "deny"; denyMessage?: string }
  | { kind: "input"; value: string }
  | { kind: "manual_task"; note: string };

export interface Budget {
  goalId: GoalId;
  sessionId: string | null;
  /** Hard ceiling in USD. Exceeding it interrupts the session and raises an APPROVAL. */
  ceilingUsd: number;
  /** Running spend tallied from `span.model_request_end.model_usage` events. */
  spentUsd: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheCreationTokens: number;
  updatedAt: string;
}

/** Registry of Managed Agents we create once and reuse (never re-create per run). */
export interface AgentRecord {
  /** Our role name, e.g. "owner" or "builder". */
  role: "owner" | "builder";
  anthropicAgentId: string;
  version: string;
  model: string;
  createdAt: string;
}

export interface SessionRecord {
  sessionId: string;
  goalId: GoalId;
  environmentId: string;
  status: SessionStatus;
  createdAt: string;
  updatedAt: string;
}
