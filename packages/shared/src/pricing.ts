import type { ModelUsage } from "./events";

/** USD per 1M tokens. Cache read ≈ 0.1× input; cache write (5-min TTL) ≈ 1.25× input. */
interface ModelPriceCard {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
}

const PRICES: Record<string, ModelPriceCard> = {
  "claude-opus-4-8": { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25 },
  "claude-opus-4-7": { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25 },
  "claude-sonnet-4-6": { input: 3, output: 15, cacheRead: 0.3, cacheWrite: 3.75 },
  "claude-haiku-4-5": { input: 1, output: 5, cacheRead: 0.1, cacheWrite: 1.25 },
};

/** Fallback to Opus pricing for unknown models so we never under-count spend. */
const DEFAULT_PRICE: ModelPriceCard = PRICES["claude-opus-4-8"]!;

function priceFor(model: string): ModelPriceCard {
  // Tolerate provider prefixes / suffixes (e.g. "anthropic.claude-opus-4-8", "...-fast").
  for (const id of Object.keys(PRICES)) {
    if (model.includes(id)) return PRICES[id]!;
  }
  return DEFAULT_PRICE;
}

/**
 * Compute the USD cost of one model request from its reported token usage.
 * Pure and deterministic — the budget governor sums this across `span.model_request_end` events.
 */
export function computeCostUsd(model: string, usage: ModelUsage): number {
  const p = priceFor(model);
  const cost =
    (usage.input_tokens * p.input +
      usage.output_tokens * p.output +
      usage.cache_read_input_tokens * p.cacheRead +
      usage.cache_creation_input_tokens * p.cacheWrite) /
    1_000_000;
  // Guard against negative/NaN inputs producing nonsense.
  return Number.isFinite(cost) && cost > 0 ? cost : 0;
}
