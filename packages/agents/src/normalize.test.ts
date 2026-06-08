import { describe, expect, it } from "vitest";
import { ingest, normalize } from "./normalize";

describe("normalize", () => {
  it("extracts text from an agent.message", () => {
    const n = normalize({
      id: "sevt_1",
      type: "agent.message",
      content: [
        { type: "text", text: "Hello " },
        { type: "text", text: "world" },
      ],
    });
    expect(n).toEqual({ kind: "message", text: "Hello world" });
  });

  it("classifies a custom tool call with its event id", () => {
    const n = normalize({
      id: "sevt_2",
      type: "agent.custom_tool_use",
      name: "request_credential",
      input: { key_name: "REPLICATE_API_TOKEN" },
    });
    expect(n).toEqual({
      kind: "custom_tool_use",
      toolName: "request_credential",
      input: { key_name: "REPLICATE_API_TOKEN" },
      toolUseEventId: "sevt_2",
    });
  });

  it("classifies an always_ask tool use as an APPROVAL gate", () => {
    const n = normalize({
      id: "sevt_3",
      type: "agent.tool_use",
      name: "bash",
      evaluated_permission: "ask",
      input: { command: "deploy.sh" },
    });
    expect(n).toMatchObject({ kind: "tool_use_ask", toolName: "bash", toolUseEventId: "sevt_3" });
  });

  it("does not treat an auto-allowed tool use as a gate", () => {
    const n = normalize({ id: "sevt_4", type: "agent.tool_use", evaluated_permission: "allow" });
    expect(n.kind).toBe("other");
  });

  it("reads the stop reason off a session idle", () => {
    const n = normalize({
      id: "sevt_5",
      type: "session.status_idle",
      stop_reason: { type: "requires_action" },
    });
    expect(n).toEqual({ kind: "session_status", status: "idle", stopReasonType: "requires_action" });
  });

  it("classifies a session.error with its type and message", () => {
    const n = normalize({
      id: "sevt_e",
      type: "session.error",
      error: { type: "billing_error", message: "credit too low" },
    });
    expect(n).toEqual({
      kind: "session_error",
      errorType: "billing_error",
      message: "credit too low",
    });
  });

  it("reads model usage off a model_request_end", () => {
    const n = normalize({
      id: "sevt_6",
      type: "span.model_request_end",
      model: "claude-sonnet-4-6",
      model_usage: { input_tokens: 100, output_tokens: 50 },
    });
    expect(n).toMatchObject({ kind: "model_usage", model: "claude-sonnet-4-6" });
    if (n.kind === "model_usage") {
      expect(n.usage.input_tokens).toBe(100);
      expect(n.usage.cache_read_input_tokens).toBe(0);
    }
  });
});

describe("ingest", () => {
  it("captures id, thread, type, payload and the normalized form", () => {
    const ev = ingest({
      id: "sevt_7",
      type: "session.thread_created",
      session_thread_id: "sthr_1",
      agent_name: "ANC Builder",
    });
    expect(ev).not.toBeNull();
    expect(ev?.anthropicEventId).toBe("sevt_7");
    expect(ev?.threadId).toBe("sthr_1");
    expect(ev?.normalized.kind).toBe("thread_created");
  });

  it("skips events without an id (cannot dedup them)", () => {
    expect(ingest({ type: "user.interrupt" })).toBeNull();
  });
});
