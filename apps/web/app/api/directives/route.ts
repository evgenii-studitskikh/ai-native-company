import { getRepo, makeRubric } from "../../../lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Operator sends a directive. We record it as a pending goal; the worker picks it up. */
export async function POST(req: Request): Promise<Response> {
  let directive: unknown;
  try {
    directive = (await req.json())?.directive;
  } catch {
    return Response.json({ error: "invalid JSON" }, { status: 400 });
  }
  if (typeof directive !== "string" || directive.trim().length === 0) {
    return Response.json({ error: "directive is required" }, { status: 400 });
  }

  const repo = getRepo();
  const goal = await repo.createGoal(directive.trim(), makeRubric(directive.trim()));
  await repo.addMessage("operator", directive.trim(), goal.id);
  return Response.json({ goal }, { status: 201 });
}
