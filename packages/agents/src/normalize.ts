import type { ModelUsage, OutcomeResult } from "@anc/shared";

/**
 * A raw Managed Agents stream/history event, viewed loosely (the beta shapes are still settling).
 * We always retain `id`, `type`, and the full payload for the activity log.
 */
export interface RawEvent {
  id?: string;
  type?: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  [key: string]: any;
}

/** What the orchestrator actually acts on, distilled from a raw event. */
export type NormalizedEvent =
  | { kind: "message"; text: string }
  | { kind: "thinking" }
  | { kind: "custom_tool_use"; toolName: string; input: unknown; toolUseEventId: string }
  | { kind: "tool_use_ask"; toolName: string; input: unknown; toolUseEventId: string }
  | { kind: "thread_created"; threadId: string; agentName: string }
  | { kind: "session_status"; status: string; stopReasonType: string | undefined }
  | { kind: "thread_status"; status: string; stopReasonType: string | undefined; threadId: string }
  | { kind: "model_usage"; model: string; usage: ModelUsage }
  | { kind: "outcome_end"; result: OutcomeResult }
  | { kind: "session_error"; errorType: string; message: string }
  | { kind: "other" };

export interface IngestedEvent {
  anthropicEventId: string;
  threadId: string | null;
  type: string;
  payload: unknown;
  normalized: NormalizedEvent;
}

function textFromContent(content: unknown): string {
  if (!Array.isArray(content)) return "";
  return content
    .filter((b): b is { type: string; text: string } => !!b && b.type === "text")
    .map((b) => b.text)
    .join("");
}

/** Distill a raw event into the typed shape the control plane reacts to. */
export function normalize(raw: RawEvent): NormalizedEvent {
  const type = raw.type ?? "";
  switch (type) {
    case "agent.message":
      return { kind: "message", text: textFromContent(raw.content) };
    case "agent.thinking":
      return { kind: "thinking" };
    case "agent.custom_tool_use":
      return {
        kind: "custom_tool_use",
        toolName: String(raw.name ?? ""),
        input: raw.input,
        toolUseEventId: String(raw.id ?? ""),
      };
    case "agent.tool_use":
      if (raw.evaluated_permission === "ask") {
        return {
          kind: "tool_use_ask",
          toolName: String(raw.name ?? ""),
          input: raw.input,
          toolUseEventId: String(raw.id ?? ""),
        };
      }
      return { kind: "other" };
    case "session.thread_created":
      return {
        kind: "thread_created",
        threadId: String(raw.session_thread_id ?? ""),
        agentName: String(raw.agent_name ?? ""),
      };
    case "session.status_idle":
    case "session.status_running":
    case "session.status_terminated":
    case "session.status_rescheduled":
      return {
        kind: "session_status",
        status: type.replace("session.status_", ""),
        stopReasonType: raw.stop_reason?.type,
      };
    case "session.thread_status_idle":
    case "session.thread_status_running":
    case "session.thread_status_terminated":
    case "session.thread_status_rescheduled":
      return {
        kind: "thread_status",
        status: type.replace("session.thread_status_", ""),
        stopReasonType: raw.stop_reason?.type,
        threadId: String(raw.session_thread_id ?? ""),
      };
    case "span.model_request_end": {
      const u = raw.model_usage ?? {};
      return {
        kind: "model_usage",
        model: String(raw.model ?? "claude-opus-4-8"),
        usage: {
          input_tokens: Number(u.input_tokens ?? 0),
          output_tokens: Number(u.output_tokens ?? 0),
          cache_read_input_tokens: Number(u.cache_read_input_tokens ?? 0),
          cache_creation_input_tokens: Number(u.cache_creation_input_tokens ?? 0),
        },
      };
    }
    case "span.outcome_evaluation_end":
      return { kind: "outcome_end", result: (raw.result ?? "needs_revision") as OutcomeResult };
    case "session.error":
      return {
        kind: "session_error",
        errorType: String(raw.error?.type ?? "error"),
        message: String(raw.error?.message ?? "Session error"),
      };
    default:
      return { kind: "other" };
  }
}

/** Wrap a raw event into the form the worker persists + reacts to. */
export function ingest(raw: RawEvent): IngestedEvent | null {
  const anthropicEventId = raw.id;
  // Some events (e.g. interrupts) may have empty ids; we can't dedup those, so skip ingestion.
  if (!anthropicEventId) return null;
  const threadId = raw.session_thread_id ? String(raw.session_thread_id) : null;
  return {
    anthropicEventId: String(anthropicEventId),
    threadId,
    type: String(raw.type ?? "unknown"),
    payload: raw,
    normalized: normalize(raw),
  };
}
