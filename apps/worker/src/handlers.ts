import type { IngestedEvent } from "@anc/agents";
import {
  actionTypeForCustomTool,
  goalStatusForOutcome,
  taskStatusWhenBlocked,
  type ActionType,
} from "@anc/shared";
import type { Deps } from "./deps";

export interface EventContext {
  goalId: string;
  sessionId: string;
}

/**
 * Apply one ingested event's effect to the control-plane state. Budget (`model_usage`) is handled
 * separately by the governor; everything else flows through here.
 */
export async function handleEvent(
  deps: Deps,
  ctx: EventContext,
  ev: IngestedEvent,
): Promise<void> {
  const n = ev.normalized;
  switch (n.kind) {
    case "thread_created": {
      // Each delegated sub-agent thread becomes a task in the tree.
      const existing = await deps.repo.findTaskByThread(n.threadId);
      if (!existing) {
        await deps.repo.createTask({
          goalId: ctx.goalId,
          title: n.agentName || "Sub-agent task",
          threadId: n.threadId,
        });
      }
      return;
    }

    case "custom_tool_use": {
      const type = actionTypeForCustomTool(n.toolName);
      if (!type) return; // unknown custom tool — ignore
      await raiseAction(deps, ctx, type, "custom_tool", n.toolUseEventId, ev.threadId, {
        prompt: promptForCustomTool(n.toolName, n.input),
        options: optionsForCustomTool(n.input),
      });
      return;
    }

    case "tool_use_ask": {
      // An always_ask built-in/MCP tool — APPROVAL via the tool_confirmation channel.
      await raiseAction(deps, ctx, "APPROVAL", "tool_confirmation", n.toolUseEventId, ev.threadId, {
        prompt: `Approve tool "${n.toolName}"? Input: ${safeJson(n.input)}`,
        options: null,
      });
      return;
    }

    case "thread_status": {
      // A finished sub-agent thread marks its task done.
      if (n.stopReasonType && n.stopReasonType !== "requires_action") {
        const task = await deps.repo.findTaskByThread(n.threadId);
        if (task && task.status !== "blocked") await deps.repo.setTaskStatus(task.id, "done");
      }
      return;
    }

    case "outcome_end": {
      await deps.repo.setGoalStatus(ctx.goalId, goalStatusForOutcome(n.result));
      return;
    }

    case "session_error": {
      // The session can't continue (e.g. billing/auth/overload). Fail the goal — so the poller
      // stops re-attaching — and surface the reason to the operator in the Conversation panel.
      await deps.repo.setGoalStatus(ctx.goalId, "failed");
      await deps.repo.addMessage(
        "owner",
        `⚠️ Session error (${n.errorType}): ${n.message}`,
        ctx.goalId,
      );
      return;
    }

    case "message":
    case "thinking":
    case "session_status":
    case "model_usage":
    case "other":
      return; // logged via event ingestion; no further state change here
  }
}

async function raiseAction(
  deps: Deps,
  ctx: EventContext,
  type: ActionType,
  responseChannel: "custom_tool" | "tool_confirmation",
  toolUseEventId: string,
  threadId: string | null,
  extra: { prompt: string; options: string[] | null },
): Promise<void> {
  const task = threadId ? await deps.repo.findTaskByThread(threadId) : null;
  if (task) await deps.repo.setTaskStatus(task.id, taskStatusWhenBlocked());
  await deps.repo.createAction({
    type,
    goalId: ctx.goalId,
    taskId: task?.id ?? null,
    prompt: extra.prompt,
    sessionId: ctx.sessionId,
    threadId,
    responseChannel,
    toolUseEventId,
    options: extra.options,
  });
}

function promptForCustomTool(toolName: string, input: unknown): string {
  const obj = (input ?? {}) as Record<string, unknown>;
  switch (toolName) {
    case "request_credential":
      return `Provide credential "${String(obj.key_name ?? "?")}" — ${String(obj.reason ?? "")}`;
    case "request_human_action":
      return String(obj.description ?? "Perform a manual action");
    case "request_approval": {
      const cost = obj.estimated_cost_usd != null ? ` (est. $${String(obj.estimated_cost_usd)})` : "";
      return `Approve: ${String(obj.what ?? "")}${cost}`;
    }
    default:
      return `Custom tool ${toolName}: ${safeJson(input)}`;
  }
}

function optionsForCustomTool(input: unknown): string[] | null {
  const obj = (input ?? {}) as Record<string, unknown>;
  return Array.isArray(obj.options) ? obj.options.map(String) : null;
}

function safeJson(v: unknown): string {
  try {
    return JSON.stringify(v);
  } catch {
    return String(v);
  }
}
