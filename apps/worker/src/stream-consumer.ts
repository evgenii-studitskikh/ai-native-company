import { ingest, type IngestedEvent, type RawEvent } from "@anc/agents";
import { isTerminalIdle, shouldIngestEvent, type SessionStatus } from "@anc/shared";
import { handleModelUsage } from "./budget-governor";
import type { Deps } from "./deps";
import { handleEvent, type EventContext } from "./handlers";

const MAX_RECONNECTS = 5;

/**
 * Drive a session to a terminal state: open the stream first, fire the kickoff, consolidate
 * history (covers any gap, since SSE has no replay), then tail the live stream — reconnecting and
 * re-consolidating on drops. Side effects are gated on first-insert so a reconnect or process
 * restart never double-creates tasks/actions.
 */
export async function runSession(
  deps: Deps,
  ctx: EventContext,
  onConnected: () => Promise<void>,
): Promise<void> {
  const seen = new Set<string>();
  let terminal = false;

  for (let attempt = 0; attempt < MAX_RECONNECTS && !terminal; attempt++) {
    let stream: AsyncIterable<RawEvent>;
    try {
      stream = await deps.adapter.openStream(ctx.sessionId);
    } catch (err) {
      console.error(`[stream] ${ctx.sessionId} failed to open (attempt ${attempt}):`, err);
      continue;
    }

    // Stream-first kickoff happens once, right after the first connection.
    if (attempt === 0) {
      try {
        await onConnected();
      } catch (err) {
        console.error(`[stream] kickoff failed for ${ctx.sessionId}:`, err);
        return;
      }
    }

    // Consolidate history to cover any gap between connect and now.
    for (const raw of await safeHistory(deps, ctx.sessionId)) {
      if (await processEvent(deps, ctx, raw, seen)) {
        terminal = true;
        break;
      }
    }
    if (terminal) break;

    try {
      for await (const raw of stream) {
        if (await processEvent(deps, ctx, raw, seen)) {
          terminal = true;
          break;
        }
      }
    } catch (err) {
      console.error(`[stream] ${ctx.sessionId} dropped (attempt ${attempt}):`, err);
    }
  }
}

async function safeHistory(deps: Deps, sessionId: string): Promise<RawEvent[]> {
  try {
    return await deps.adapter.listHistory(sessionId);
  } catch (err) {
    console.error(`[stream] history fetch failed for ${sessionId}:`, err);
    return [];
  }
}

/** Persist + react to one raw event. Returns true if the session is now terminal for this run. */
async function processEvent(
  deps: Deps,
  ctx: EventContext,
  raw: RawEvent,
  seen: Set<string>,
): Promise<boolean> {
  const ev = ingest(raw);
  if (!ev) return false;

  let tripped = false;
  if (shouldIngestEvent(seen, ev.anthropicEventId)) {
    seen.add(ev.anthropicEventId);
    const inserted = await deps.repo.insertEventIfNew({
      anthropicEventId: ev.anthropicEventId,
      sessionId: ctx.sessionId,
      threadId: ev.threadId,
      type: ev.type,
      payload: ev.payload,
    });
    if (inserted) tripped = await applySideEffects(deps, ctx, ev);
  }

  return tripped || isTerminalEvent(ev);
}

/** Returns true if a budget trip occurred (session interrupted → end this run). */
async function applySideEffects(deps: Deps, ctx: EventContext, ev: IngestedEvent): Promise<boolean> {
  const n = ev.normalized;
  if (n.kind === "model_usage") {
    return handleModelUsage(deps, ctx.goalId, ctx.sessionId, n.model, n.usage);
  }
  if (n.kind === "session_status") {
    await deps.repo.setSessionStatus(ctx.sessionId, mapSessionStatus(n.status));
  }
  await handleEvent(deps, ctx, ev);
  return false;
}

function isTerminalEvent(ev: IngestedEvent): boolean {
  const n = ev.normalized;
  if (n.kind !== "session_status") return false;
  if (n.status === "terminated") return true;
  if (n.status === "idle") return isTerminalIdle(n.stopReasonType);
  return false;
}

function mapSessionStatus(status: string): SessionStatus {
  switch (status) {
    case "running":
      return "running";
    case "idle":
      return "idle";
    case "terminated":
      return "terminated";
    case "rescheduled":
      return "rescheduling";
    default:
      return "scheduled";
  }
}
