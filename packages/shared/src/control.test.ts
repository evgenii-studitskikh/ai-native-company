import { describe, expect, it } from "vitest";
import {
  actionTypeForCustomTool,
  canTransitionAction,
  computeCostUsd,
  CUSTOM_TOOLS,
  goalStatusForOutcome,
  isBudgetExceeded,
  isTerminalIdle,
  shouldIngestEvent,
} from "./index";

describe("computeCostUsd", () => {
  it("prices an Opus request from token usage", () => {
    // 1M input @ $5, 1M output @ $25 = $30
    const cost = computeCostUsd("claude-opus-4-8", {
      input_tokens: 1_000_000,
      output_tokens: 1_000_000,
      cache_read_input_tokens: 0,
      cache_creation_input_tokens: 0,
    });
    expect(cost).toBeCloseTo(30, 6);
  });

  it("prices cache reads at ~0.1x input", () => {
    const cost = computeCostUsd("claude-opus-4-8", {
      input_tokens: 0,
      output_tokens: 0,
      cache_read_input_tokens: 1_000_000,
      cache_creation_input_tokens: 0,
    });
    expect(cost).toBeCloseTo(0.5, 6);
  });

  it("tolerates provider-prefixed model ids", () => {
    const cost = computeCostUsd("anthropic.claude-sonnet-4-6", {
      input_tokens: 1_000_000,
      output_tokens: 0,
      cache_read_input_tokens: 0,
      cache_creation_input_tokens: 0,
    });
    expect(cost).toBeCloseTo(3, 6);
  });

  it("never under-counts an unknown model (falls back to Opus)", () => {
    const cost = computeCostUsd("some-future-model", {
      input_tokens: 1_000_000,
      output_tokens: 0,
      cache_read_input_tokens: 0,
      cache_creation_input_tokens: 0,
    });
    expect(cost).toBeCloseTo(5, 6);
  });

  it("returns 0 for garbage usage rather than NaN", () => {
    const cost = computeCostUsd("claude-opus-4-8", {
      input_tokens: Number.NaN,
      output_tokens: 0,
      cache_read_input_tokens: 0,
      cache_creation_input_tokens: 0,
    });
    expect(cost).toBe(0);
  });
});

describe("actionTypeForCustomTool", () => {
  it("maps each custom tool to its mandatory-action type", () => {
    expect(actionTypeForCustomTool(CUSTOM_TOOLS.requestCredential)).toBe("INPUT");
    expect(actionTypeForCustomTool(CUSTOM_TOOLS.requestHumanAction)).toBe("MANUAL_TASK");
    expect(actionTypeForCustomTool(CUSTOM_TOOLS.requestApproval)).toBe("APPROVAL");
  });

  it("returns null for an unknown tool", () => {
    expect(actionTypeForCustomTool("definitely_not_a_tool")).toBeNull();
  });
});

describe("isTerminalIdle", () => {
  it("treats requires_action as non-terminal (waiting on the operator)", () => {
    expect(isTerminalIdle("requires_action")).toBe(false);
  });

  it("treats end_turn / retries_exhausted as terminal", () => {
    expect(isTerminalIdle("end_turn")).toBe(true);
    expect(isTerminalIdle("retries_exhausted")).toBe(true);
  });

  it("treats a missing stop reason as non-terminal", () => {
    expect(isTerminalIdle(undefined)).toBe(false);
  });
});

describe("canTransitionAction", () => {
  it("allows open -> resolved and open -> expired only", () => {
    expect(canTransitionAction("open", "resolved")).toBe(true);
    expect(canTransitionAction("open", "expired")).toBe(true);
  });

  it("forbids resolving an already-resolved action (idempotency guard)", () => {
    expect(canTransitionAction("resolved", "resolved")).toBe(false);
    expect(canTransitionAction("expired", "resolved")).toBe(false);
  });
});

describe("isBudgetExceeded", () => {
  it("allows spending exactly up to the ceiling", () => {
    expect(isBudgetExceeded(5, 5)).toBe(false);
  });

  it("trips strictly above the ceiling", () => {
    expect(isBudgetExceeded(5.01, 5)).toBe(true);
  });
});

describe("shouldIngestEvent", () => {
  it("dedupes by Anthropic event id", () => {
    const seen = new Set(["sevt_1", "sevt_2"]);
    expect(shouldIngestEvent(seen, "sevt_3")).toBe(true);
    expect(shouldIngestEvent(seen, "sevt_1")).toBe(false);
  });
});

describe("goalStatusForOutcome", () => {
  it("maps grader results to goal status", () => {
    expect(goalStatusForOutcome("satisfied")).toBe("satisfied");
    expect(goalStatusForOutcome("failed")).toBe("failed");
    expect(goalStatusForOutcome("needs_revision")).toBe("in_progress");
    expect(goalStatusForOutcome("max_iterations_reached")).toBe("blocked");
    expect(goalStatusForOutcome("interrupted")).toBe("blocked");
  });
});
