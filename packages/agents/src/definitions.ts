import { CUSTOM_TOOLS } from "@anc/shared";

/**
 * Agent, environment, and tool definitions for Slice 1. These are the configuration we hand to
 * Managed Agents when we create the (reusable, versioned) agents and environment once.
 */

export const OWNER_MODEL = "claude-opus-4-8";
export const BUILDER_MODEL = "claude-sonnet-4-6";

export const ENVIRONMENT_NAME = "anc-slice1";
export const OWNER_AGENT_NAME = "ANC Owner";
export const BUILDER_AGENT_NAME = "ANC Builder";

/** Built-in toolset that gives agents bash/file/code/web in the sandbox container. */
const AGENT_TOOLSET = { type: "agent_toolset_20260401" as const };

/**
 * The custom tools that let an agent escalate to the operator. The orchestrator handles each
 * `agent.custom_tool_use` by opening a mandatory action and replying with `user.custom_tool_result`
 * once the operator resolves it.
 */
export const CUSTOM_TOOL_DEFS = [
  {
    type: "custom" as const,
    name: CUSTOM_TOOLS.requestCredential,
    description:
      "Request a credential or secret value from the human operator (e.g. an API key). The " +
      "session will pause until the operator provides it. Use this whenever you need a secret " +
      "you do not have — never invent or guess credentials.",
    input_schema: {
      type: "object",
      properties: {
        key_name: { type: "string", description: "Identifier for the credential, e.g. REPLICATE_API_TOKEN" },
        reason: { type: "string", description: "Why you need it" },
      },
      required: ["key_name", "reason"],
    },
  },
  {
    type: "custom" as const,
    name: CUSTOM_TOOLS.requestHumanAction,
    description:
      "Ask the human operator to perform a real-world action you cannot do yourself (e.g. register " +
      "a domain, create an external account). The session pauses until the operator marks it done.",
    input_schema: {
      type: "object",
      properties: {
        description: { type: "string", description: "Exactly what the operator should do" },
      },
      required: ["description"],
    },
  },
  {
    type: "custom" as const,
    name: CUSTOM_TOOLS.requestApproval,
    description:
      "Request operator approval before a consequential side effect: spending money, deploying to " +
      "production, or touching an external account. The session pauses until the operator approves " +
      "or denies. Per the Balanced autonomy policy you MUST call this before any such action.",
    input_schema: {
      type: "object",
      properties: {
        what: { type: "string", description: "The action you want to take" },
        estimated_cost_usd: { type: "number", description: "Estimated cost in USD, if any" },
      },
      required: ["what"],
    },
  },
];

const OWNER_SYSTEM = `You are the Owner of an AI-native software company. You receive high-level
directives from the human operator and turn them into delivered outcomes by delegating to your
sub-agents (currently a Builder that writes and tests code in a sandbox).

Operating rules:
- Decompose the directive into concrete steps and delegate execution to the Builder; do not write
  large amounts of code yourself.
- Follow the Balanced autonomy policy: act freely on planning and sandboxed work, but require
  operator approval (via the request_approval tool) before spending money, deploying to
  production, or touching external accounts.
- When you or a sub-agent needs a secret, call request_credential. When something requires a
  real-world human action, call request_human_action.
- Keep the operator informed with brief, meaningful progress updates. Stop when the outcome's
  rubric is satisfied.`;

const BUILDER_SYSTEM = `You are a Builder sub-agent in an AI-native software company. You write,
run, and test code in an isolated sandbox container to accomplish the task the Owner delegates.

Operating rules:
- Work directly in the sandbox: scaffold projects, install dependencies, run tests. This is free
  and ungated — just do it.
- Before any consequential side effect (spending money, deploying to production, calling a paid
  external API, touching an external account), STOP and call request_approval first.
- If you need a credential you do not have, call request_credential — never fabricate secrets.
- Write deliverable artifacts to /mnt/session/outputs/ so they can be retrieved afterward.`;

export interface AgentDefinition {
  role: "owner" | "builder";
  name: string;
  model: string;
  system: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  tools: any[];
}

/** Builder is created first; the Owner references it in its multiagent roster. */
export function builderDefinition(): AgentDefinition {
  return {
    role: "builder",
    name: BUILDER_AGENT_NAME,
    model: BUILDER_MODEL,
    system: BUILDER_SYSTEM,
    tools: [AGENT_TOOLSET, ...CUSTOM_TOOL_DEFS],
  };
}

export function ownerDefinition(): AgentDefinition {
  return {
    role: "owner",
    name: OWNER_AGENT_NAME,
    model: OWNER_MODEL,
    system: OWNER_SYSTEM,
    tools: [AGENT_TOOLSET, ...CUSTOM_TOOL_DEFS],
  };
}

/** A `cloud` environment with package managers allowed so the Builder can install deps. */
export function environmentConfig() {
  return {
    name: ENVIRONMENT_NAME,
    config: {
      type: "cloud" as const,
      networking: { type: "limited" as const, allow_package_managers: true },
    },
  };
}
