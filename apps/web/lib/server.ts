import { ManagedAgentsAdapter } from "@anc/agents";
import { Repo } from "@anc/db";
import type { DashboardState } from "./state";

let repo: Repo | null = null;
let adapter: ManagedAgentsAdapter | null = null;

export function getRepo(): Repo {
  return (repo ??= new Repo());
}

export function getAdapter(): ManagedAgentsAdapter {
  return (adapter ??= new ManagedAgentsAdapter());
}

/**
 * Build a default gradeable rubric from a directive. For Slice 1 every goal stops short of real
 * deploys / paid calls, so the rubric encodes exactly the spine we want to prove.
 */
export function makeRubric(directive: string): string {
  return [
    `The directive "${directive}" is satisfied when:`,
    "- A minimal, working implementation has been scaffolded in the sandbox.",
    "- A smoke test passes.",
    "- A README in /mnt/session/outputs/ documents the architecture and how to run it.",
    "- No real deployment or paid external API call was made without explicit operator approval.",
    "If you need a credential, request it. If a step needs operator approval (spend/deploy/external),",
    "request approval rather than proceeding.",
  ].join("\n");
}

/** Assemble the full dashboard snapshot. */
export async function buildDashboardState(): Promise<DashboardState> {
  const r = getRepo();
  const goals = await r.listGoals();
  const goalViews = await Promise.all(
    goals.map(async (goal) => ({
      goal,
      tasks: await r.listTasksByGoal(goal.id),
      budget: await r.getBudget(goal.id),
    })),
  );
  const [openActions, recentEvents, messages] = await Promise.all([
    r.listOpenActions(),
    r.listRecentEvents(80),
    r.listMessages(),
  ]);
  return { goals: goalViews, openActions, recentEvents, messages };
}
