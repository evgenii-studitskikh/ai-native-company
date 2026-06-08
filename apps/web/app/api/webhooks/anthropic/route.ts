import { getAdapter, getRepo } from "../../../../lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Inbound Anthropic webhooks (session/thread state changes). For Slice 1 the worker's live stream
 * is the primary signal; this endpoint verifies the signature and mirrors session status so the
 * dashboard stays fresh even if a stream drops. Always returns 2xx on success to ack.
 */
export async function POST(req: Request): Promise<Response> {
  const rawBody = await req.text();
  const headers = Object.fromEntries(req.headers.entries());

  let event: { data?: { type?: string; id?: string } };
  try {
    event = getAdapter().unwrapWebhook(rawBody, headers);
  } catch (err) {
    console.error("[webhook] signature verification failed:", err);
    return new Response("invalid signature", { status: 400 });
  }

  try {
    await mirrorSessionStatus(event?.data);
  } catch (err) {
    console.error("[webhook] handler error:", err);
  }
  return new Response(null, { status: 204 });
}

async function mirrorSessionStatus(data: { type?: string; id?: string } | undefined): Promise<void> {
  if (!data?.type || !data.id) return;
  const map: Record<string, "scheduled" | "running" | "idle" | "terminated"> = {
    "session.status_scheduled": "scheduled",
    "session.status_run_started": "running",
    "session.status_idled": "idle",
    "session.status_terminated": "terminated",
  };
  const status = map[data.type];
  if (status) await getRepo().setSessionStatus(data.id, status);
}
