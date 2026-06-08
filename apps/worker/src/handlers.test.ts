import { applyActionResolution, type IngestedEvent, type ManagedAgentsAdapter } from "@anc/agents";
import type { Repo } from "@anc/db";
import type { Action, Budget, Message, Task } from "@anc/shared";
import { describe, expect, it } from "vitest";
import { handleModelUsage } from "./budget-governor";
import { handleEvent } from "./handlers";

/** Minimal in-memory Repo capturing just the methods these paths touch. */
class FakeRepo {
  tasks: Task[] = [];
  actions: Action[] = [];
  goalStatus = new Map<string, string>();
  budget: Budget;
  private seq = 0;

  constructor(budget: Budget) {
    this.budget = budget;
  }

  async findTaskByThread(threadId: string): Promise<Task | null> {
    return this.tasks.find((t) => t.threadId === threadId) ?? null;
  }
  async createTask(input: { goalId: string; title: string; threadId?: string | null }): Promise<Task> {
    const t: Task = {
      id: `task_${++this.seq}`,
      goalId: input.goalId,
      title: input.title,
      status: "running",
      threadId: input.threadId ?? null,
      parentTaskId: null,
      createdAt: "",
      updatedAt: "",
    };
    this.tasks.push(t);
    return t;
  }
  async setTaskStatus(id: string, status: Task["status"]): Promise<void> {
    const t = this.tasks.find((x) => x.id === id);
    if (t) t.status = status;
  }
  async createAction(input: Omit<Action, "id" | "status" | "resolution" | "createdAt" | "resolvedAt" | "options"> & { options?: string[] | null }): Promise<Action> {
    const a: Action = {
      id: `act_${++this.seq}`,
      status: "open",
      resolution: null,
      createdAt: "",
      resolvedAt: null,
      options: input.options ?? null,
      type: input.type,
      goalId: input.goalId,
      taskId: input.taskId,
      prompt: input.prompt,
      sessionId: input.sessionId,
      threadId: input.threadId,
      responseChannel: input.responseChannel,
      toolUseEventId: input.toolUseEventId,
    };
    this.actions.push(a);
    return a;
  }
  messages: Array<{ role: string; content: string; goalId: string | null }> = [];
  async setGoalStatus(id: string, status: string): Promise<void> {
    this.goalStatus.set(id, status);
  }
  async addMessage(role: string, content: string, goalId: string | null): Promise<Message> {
    this.messages.push({ role, content, goalId });
    return { id: "m", role: role as Message["role"], content, goalId, createdAt: "" };
  }
  async addUsage(): Promise<Budget> {
    return this.budget;
  }
  async listOpenActions(): Promise<Action[]> {
    return this.actions.filter((a) => a.status === "open");
  }
}

/** Records calls made to Managed Agents. */
class FakeAdapter {
  calls: Array<{ method: string; args: unknown[] }> = [];
  async interrupt(...args: unknown[]): Promise<void> {
    this.calls.push({ method: "interrupt", args });
  }
  async sendCustomToolResult(...args: unknown[]): Promise<void> {
    this.calls.push({ method: "sendCustomToolResult", args });
  }
  async sendToolConfirmation(...args: unknown[]): Promise<void> {
    this.calls.push({ method: "sendToolConfirmation", args });
  }
}

const budget = (over: boolean): Budget => ({
  goalId: "g1",
  sessionId: "sesn_1",
  ceilingUsd: 5,
  spentUsd: over ? 6 : 1,
  inputTokens: 0,
  outputTokens: 0,
  cacheReadTokens: 0,
  cacheCreationTokens: 0,
  updatedAt: "",
});

function deps(repo: FakeRepo, adapter = new FakeAdapter()) {
  return { repo: repo as unknown as Repo, adapter: adapter as unknown as ManagedAgentsAdapter };
}

const customToolUse = (toolName: string, input: unknown): IngestedEvent => ({
  anthropicEventId: "sevt_1",
  threadId: "sthr_1",
  type: "agent.custom_tool_use",
  payload: {},
  normalized: { kind: "custom_tool_use", toolName, input, toolUseEventId: "sevt_1" },
});

describe("handleEvent: escalations become actions", () => {
  it("request_credential becomes an INPUT action on the custom_tool channel", async () => {
    const repo = new FakeRepo(budget(false));
    await repo.createTask({ goalId: "g1", title: "Builder", threadId: "sthr_1" });

    await handleEvent(deps(repo), { goalId: "g1", sessionId: "sesn_1" }, customToolUse("request_credential", { key_name: "REPLICATE_API_TOKEN", reason: "image gen" }));

    expect(repo.actions).toHaveLength(1);
    const action = repo.actions[0]!;
    expect(action.type).toBe("INPUT");
    expect(action.responseChannel).toBe("custom_tool");
    expect(action.toolUseEventId).toBe("sevt_1");
    // The owning task is blocked while we wait on the operator.
    expect(repo.tasks[0]!.status).toBe("blocked");
  });

  it("request_approval becomes an APPROVAL action", async () => {
    const repo = new FakeRepo(budget(false));
    await handleEvent(deps(repo), { goalId: "g1", sessionId: "sesn_1" }, customToolUse("request_approval", { what: "spend $20 on Replicate" }));
    expect(repo.actions[0]!.type).toBe("APPROVAL");
    expect(repo.actions[0]!.responseChannel).toBe("custom_tool");
  });

  it("an always_ask tool_use becomes an APPROVAL on the tool_confirmation channel", async () => {
    const repo = new FakeRepo(budget(false));
    const ev: IngestedEvent = {
      anthropicEventId: "sevt_9",
      threadId: null,
      type: "agent.tool_use",
      payload: {},
      normalized: { kind: "tool_use_ask", toolName: "bash", input: { command: "deploy" }, toolUseEventId: "sevt_9" },
    };
    await handleEvent(deps(repo), { goalId: "g1", sessionId: "sesn_1" }, ev);
    expect(repo.actions[0]!).toMatchObject({ type: "APPROVAL", responseChannel: "tool_confirmation" });
  });
});

describe("handleEvent: session errors are surfaced", () => {
  it("a session.error fails the goal and posts the reason as an Owner message", async () => {
    const repo = new FakeRepo(budget(false));
    const ev: IngestedEvent = {
      anthropicEventId: "sevt_err",
      threadId: null,
      type: "session.error",
      payload: {},
      normalized: {
        kind: "session_error",
        errorType: "billing_error",
        message: "Your credit balance is too low.",
      },
    };
    await handleEvent(deps(repo), { goalId: "g1", sessionId: "sesn_1" }, ev);
    expect(repo.goalStatus.get("g1")).toBe("failed");
    expect(repo.messages[0]).toMatchObject({ role: "owner", goalId: "g1" });
    expect(repo.messages[0]!.content).toContain("billing_error");
  });
});

describe("applyActionResolution sends the right thing back", () => {
  it("an INPUT resolution sends the value as a custom_tool_result and unblocks the task", async () => {
    const repo = new FakeRepo(budget(false));
    const adapter = new FakeAdapter();
    const task = await repo.createTask({ goalId: "g1", title: "Builder", threadId: "sthr_1" });
    await repo.setTaskStatus(task.id, "blocked");
    const action = await repo.createAction({
      type: "INPUT",
      goalId: "g1",
      taskId: task.id,
      prompt: "Provide credential",
      sessionId: "sesn_1",
      threadId: "sthr_1",
      responseChannel: "custom_tool",
      toolUseEventId: "sevt_1",
    });

    await applyActionResolution(adapter as unknown as ManagedAgentsAdapter, repo as unknown as Repo, action, { kind: "input", value: "r8_secret" });

    const call = adapter.calls.find((c) => c.method === "sendCustomToolResult");
    expect(call?.args).toEqual(["sesn_1", "sevt_1", "r8_secret", "sthr_1"]);
    expect(repo.tasks[0]!.status).toBe("running");
  });
});

describe("budget governor", () => {
  it("interrupts the session and raises a budget APPROVAL when the ceiling is exceeded", async () => {
    const repo = new FakeRepo(budget(true));
    const adapter = new FakeAdapter();
    const tripped = await handleModelUsage(
      { repo: repo as unknown as Repo, adapter: adapter as unknown as ManagedAgentsAdapter },
      "g1",
      "sesn_1",
      "claude-opus-4-8",
      { input_tokens: 1, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
    );
    expect(tripped).toBe(true);
    expect(adapter.calls.some((c) => c.method === "interrupt")).toBe(true);
    expect(repo.actions[0]!).toMatchObject({ responseChannel: "budget", type: "APPROVAL" });
    expect(repo.goalStatus.get("g1")).toBe("blocked");
  });

  it("does not interrupt while under budget", async () => {
    const repo = new FakeRepo(budget(false));
    const adapter = new FakeAdapter();
    const tripped = await handleModelUsage(
      { repo: repo as unknown as Repo, adapter: adapter as unknown as ManagedAgentsAdapter },
      "g1",
      "sesn_1",
      "claude-opus-4-8",
      { input_tokens: 1, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
    );
    expect(tripped).toBe(false);
    expect(adapter.calls).toHaveLength(0);
  });
});
