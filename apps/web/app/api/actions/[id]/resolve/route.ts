import { applyActionResolution } from "@anc/agents";
import type { ActionResolution } from "@anc/shared";
import { getAdapter, getRepo } from "../../../../../lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Operator resolves a mandatory action; we record it and reply to Managed Agents accordingly. */
export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await context.params;

  let resolution: ActionResolution;
  try {
    resolution = (await req.json()) as ActionResolution;
  } catch {
    return Response.json({ error: "invalid JSON" }, { status: 400 });
  }
  if (!isResolution(resolution)) {
    return Response.json({ error: "invalid resolution" }, { status: 400 });
  }

  const repo = getRepo();
  // resolveAction only succeeds if the action is still open (guards double-resolve).
  const action = await repo.resolveAction(id, resolution);
  if (!action) {
    return Response.json({ error: "action not found or already resolved" }, { status: 409 });
  }

  try {
    await applyActionResolution(getAdapter(), repo, action, resolution);
  } catch (err) {
    console.error("[api/actions/resolve]", err);
    return Response.json({ error: "failed to deliver resolution" }, { status: 502 });
  }
  return Response.json({ ok: true });
}

function isResolution(v: unknown): v is ActionResolution {
  if (!v || typeof v !== "object") return false;
  const r = v as Record<string, unknown>;
  if (r.kind === "approval") return r.decision === "allow" || r.decision === "deny";
  if (r.kind === "input") return typeof r.value === "string";
  if (r.kind === "manual_task") return typeof r.note === "string";
  return false;
}
