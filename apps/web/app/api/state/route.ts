import { buildDashboardState } from "../../../lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  try {
    const state = await buildDashboardState();
    return Response.json(state);
  } catch (err) {
    console.error("[api/state]", err);
    return Response.json({ error: "failed to load state" }, { status: 500 });
  }
}
