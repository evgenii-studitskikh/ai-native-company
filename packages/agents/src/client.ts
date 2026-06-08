import Anthropic from "@anthropic-ai/sdk";

let client: Anthropic | null = null;

/** Shared Anthropic client. Reads ANTHROPIC_API_KEY from the environment. */
export function getAnthropic(): Anthropic {
  if (client) return client;
  if (!process.env.ANTHROPIC_API_KEY) {
    throw new Error("ANTHROPIC_API_KEY is not set");
  }
  client = new Anthropic();
  return client;
}

/**
 * The Managed Agents surface is beta and its TypeScript types are still settling. We deliberately
 * access it through a loose view so a beta type rename can't break the whole build — this is the
 * single isolation point the plan calls for. Everything the rest of the codebase touches goes
 * through the strongly-typed {@link ManagedAgentsAdapter}.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type BetaSurface = any;

export function beta(): BetaSurface {
  return getAnthropic().beta as BetaSurface;
}
