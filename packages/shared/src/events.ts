/**
 * Activity-log events. We mirror every Managed Agents session/agent event we ingest into an
 * append-only `events` table (deduped by Anthropic event id), and the dashboard renders from it.
 */

/**
 * The Managed Agents event types we care about, by dot-notation name. This is not exhaustive of
 * the platform's stream; it's the subset the control plane reacts to or displays.
 */
export const MA_EVENT_TYPES = {
  agentMessage: "agent.message",
  agentThinking: "agent.thinking",
  agentToolUse: "agent.tool_use",
  agentToolResult: "agent.tool_result",
  agentCustomToolUse: "agent.custom_tool_use",
  sessionStatusRunning: "session.status_running",
  sessionStatusIdle: "session.status_idle",
  sessionStatusTerminated: "session.status_terminated",
  sessionThreadCreated: "session.thread_created",
  sessionThreadStatusIdle: "session.thread_status_idle",
  spanModelRequestEnd: "span.model_request_end",
  outcomeEvaluationEnd: "span.outcome_evaluation_end",
} as const;

export type MaEventType = (typeof MA_EVENT_TYPES)[keyof typeof MA_EVENT_TYPES];

/** Token usage carried on `span.model_request_end.model_usage`. */
export interface ModelUsage {
  input_tokens: number;
  output_tokens: number;
  cache_read_input_tokens: number;
  cache_creation_input_tokens: number;
}

/** Result of an outcome grading iteration (`span.outcome_evaluation_end.result`). */
export const OUTCOME_RESULTS = [
  "satisfied",
  "needs_revision",
  "max_iterations_reached",
  "failed",
  "interrupted",
] as const;
export type OutcomeResult = (typeof OUTCOME_RESULTS)[number];

/** A normalized, persisted activity event (one row in the `events` table). */
export interface ActivityEvent {
  /** Our row id. */
  id: string;
  /** Anthropic event id — the dedup key. */
  anthropicEventId: string;
  sessionId: string;
  /** Subagent thread id, when the event belongs to a delegated thread. */
  threadId: string | null;
  /** Raw Managed Agents event `type`, e.g. "agent.message". */
  type: string;
  /** The raw event payload, retained verbatim for the activity log and debugging. */
  payload: unknown;
  createdAt: string;
}
