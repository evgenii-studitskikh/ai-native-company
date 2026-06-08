import type { AgentRecord } from "@anc/shared";
import type { Repo } from "@anc/db";
import { beta } from "./client";
import {
  builderDefinition,
  ENVIRONMENT_NAME,
  environmentConfig,
  ownerDefinition,
} from "./definitions";
import type { RawEvent } from "./normalize";

export interface SetupResult {
  environmentId: string;
  owner: AgentRecord;
  builder: AgentRecord;
}

export interface OutputFile {
  id: string;
  filename: string;
  sizeBytes: number;
}

/**
 * The one place the rest of the system talks to Claude Managed Agents. Every method below is the
 * strongly-typed contract; the beta REST shapes live behind {@link beta}. If Anthropic renames a
 * beta field, the fix is contained to this file.
 */
export class ManagedAgentsAdapter {
  /**
   * Ensure the reusable environment and agents exist. Agents are created **once** and their ids
   * are persisted in our registry; we never re-create them per run (the #1 Managed Agents
   * anti-pattern).
   */
  async ensureSetup(repo: Repo): Promise<SetupResult> {
    const environmentId = await this.ensureEnvironment();

    let builder = await repo.getAgent("builder");
    if (!builder) {
      const def = builderDefinition();
      const created = await beta().agents.create({
        name: def.name,
        model: def.model,
        system: def.system,
        tools: def.tools,
      });
      builder = await repo.saveAgent({
        role: "builder",
        anthropicAgentId: created.id,
        version: String(created.version),
        model: def.model,
      });
    }

    let owner = await repo.getAgent("owner");
    if (!owner) {
      const def = ownerDefinition();
      const created = await beta().agents.create({
        name: def.name,
        model: def.model,
        system: def.system,
        tools: def.tools,
        multiagent: { type: "coordinator", agents: [builder.anthropicAgentId] },
      });
      owner = await repo.saveAgent({
        role: "owner",
        anthropicAgentId: created.id,
        version: String(created.version),
        model: def.model,
      });
    }

    return { environmentId, owner, builder };
  }

  /** Find the environment by name (idempotent) or create it. */
  private async ensureEnvironment(): Promise<string> {
    const existing = await beta().environments.list();
    const match = (existing?.data ?? []).find(
      (e: { name?: string; id: string }) => e.name === ENVIRONMENT_NAME,
    );
    if (match) return match.id;
    const created = await beta().environments.create(environmentConfig());
    return created.id;
  }

  /** Create a session driving one goal, referencing the Owner agent. */
  async createSession(ownerAgentId: string, environmentId: string, title: string): Promise<string> {
    const session = await beta().sessions.create({
      agent: ownerAgentId,
      environment_id: environmentId,
      title,
    });
    return session.id;
  }

  async getSessionStatus(sessionId: string): Promise<string> {
    const session = await beta().sessions.retrieve(sessionId);
    return session.status;
  }

  /** Kick off rubric-graded work. The agent starts on receipt — do not also send a user message. */
  async defineOutcome(
    sessionId: string,
    description: string,
    rubric: string,
    maxIterations = 5,
  ): Promise<void> {
    await beta().sessions.events.send(sessionId, {
      events: [
        {
          type: "user.define_outcome",
          description,
          rubric: { type: "text", content: rubric },
          max_iterations: maxIterations,
        },
      ],
    });
  }

  async sendUserMessage(sessionId: string, text: string): Promise<void> {
    await beta().sessions.events.send(sessionId, {
      events: [{ type: "user.message", content: [{ type: "text", text }] }],
    });
  }

  /** Resolve an INPUT / MANUAL_TASK / request_approval custom tool. */
  async sendCustomToolResult(
    sessionId: string,
    customToolUseId: string,
    text: string,
    threadId: string | null,
  ): Promise<void> {
    const event: Record<string, unknown> = {
      type: "user.custom_tool_result",
      custom_tool_use_id: customToolUseId,
      content: [{ type: "text", text }],
    };
    if (threadId) event.session_thread_id = threadId;
    await beta().sessions.events.send(sessionId, { events: [event] });
  }

  /** Resolve an APPROVAL raised by an `always_ask` built-in/MCP tool. */
  async sendToolConfirmation(
    sessionId: string,
    toolUseId: string,
    decision: "allow" | "deny",
    threadId: string | null,
    denyMessage?: string,
  ): Promise<void> {
    const event: Record<string, unknown> = {
      type: "user.tool_confirmation",
      tool_use_id: toolUseId,
      result: decision,
    };
    if (decision === "deny" && denyMessage) event.deny_message = denyMessage;
    if (threadId) event.session_thread_id = threadId;
    await beta().sessions.events.send(sessionId, { events: [event] });
  }

  /** Halt a running session at a safe boundary (used by the budget governor). */
  async interrupt(sessionId: string): Promise<void> {
    await beta().sessions.events.send(sessionId, { events: [{ type: "user.interrupt" }] });
  }

  /**
   * Open the live SSE stream of events for a session. Call this and begin iterating it BEFORE
   * sending the kickoff event, so no early events are missed (the stream has no replay).
   */
  async openStream(sessionId: string): Promise<AsyncIterable<RawEvent>> {
    return (await beta().sessions.events.stream(sessionId)) as AsyncIterable<RawEvent>;
  }

  /** Full event history (used to consolidate after a stream reconnect). */
  async listHistory(sessionId: string): Promise<RawEvent[]> {
    const res = await beta().sessions.events.list(sessionId);
    return (res?.data ?? []) as RawEvent[];
  }

  /** Artifacts the agent wrote to /mnt/session/outputs/. */
  async listOutputs(sessionId: string): Promise<OutputFile[]> {
    const res = await beta().files.list({
      scope_id: sessionId,
      betas: ["managed-agents-2026-04-01"],
    });
    return ((res?.data ?? []) as Array<{ id: string; filename: string; size_bytes: number }>).map(
      (f) => ({ id: f.id, filename: f.filename, sizeBytes: f.size_bytes }),
    );
  }

  /** Verify + parse an inbound Anthropic webhook. Reads ANTHROPIC_WEBHOOK_SIGNING_KEY from env. */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  unwrapWebhook(rawBody: string, headers: Record<string, string>): any {
    return beta().webhooks.unwrap(rawBody, { headers });
  }
}
