"use client";

import type { Action, ActionResolution, ActivityEvent } from "@anc/shared";
import { useCallback, useEffect, useRef, useState } from "react";
import type { DashboardState, GoalView } from "../lib/state";

const POLL_MS = 2000;

export default function Page() {
  const [state, setState] = useState<DashboardState | null>(null);
  const [directive, setDirective] = useState("");
  const [sending, setSending] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch("/api/state", { cache: "no-store" });
      if (res.ok) setState((await res.json()) as DashboardState);
    } catch {
      /* transient — next poll retries */
    }
  }, []);

  useEffect(() => {
    void refresh();
    const t = setInterval(() => void refresh(), POLL_MS);
    return () => clearInterval(t);
  }, [refresh]);

  const sendDirective = async () => {
    const text = directive.trim();
    if (!text) return;
    setSending(true);
    try {
      await fetch("/api/directives", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ directive: text }),
      });
      setDirective("");
      await refresh();
    } finally {
      setSending(false);
    }
  };

  const resolve = async (action: Action, resolution: ActionResolution) => {
    await fetch(`/api/actions/${action.id}/resolve`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(resolution),
    });
    await refresh();
  };

  return (
    <div className="app">
      <div className="topbar">
        <h1>AI-Native Company — Control Plane</h1>
        <span className="sub">Slice 1 · the spine</span>
      </div>

      <div className="panel">
        <h2>Directive to the Owner</h2>
        <div className="directive">
          <textarea
            value={directive}
            placeholder='e.g. "Start the manga-generator project."'
            onChange={(e) => setDirective(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void sendDirective();
            }}
          />
          <button disabled={sending || !directive.trim()} onClick={() => void sendDirective()}>
            {sending ? "Sending…" : "Send"}
          </button>
        </div>
      </div>

      <ActionInbox actions={state?.openActions ?? []} onResolve={resolve} />

      <div className="grid">
        <div>
          <Goals goals={state?.goals ?? []} />
        </div>
        <div>
          <ActivityLog events={state?.recentEvents ?? []} />
          <Messages messages={state?.messages ?? []} />
        </div>
      </div>
    </div>
  );
}

function ActionInbox({
  actions,
  onResolve,
}: {
  actions: Action[];
  onResolve: (a: Action, r: ActionResolution) => Promise<void>;
}) {
  return (
    <div className="panel">
      <h2>Mandatory Action Inbox {actions.length > 0 ? `(${actions.length})` : ""}</h2>
      {actions.length === 0 ? (
        <div className="empty">Nothing needs you right now.</div>
      ) : (
        actions.map((a) => <ActionCard key={a.id} action={a} onResolve={onResolve} />)
      )}
    </div>
  );
}

function ActionCard({
  action,
  onResolve,
}: {
  action: Action;
  onResolve: (a: Action, r: ActionResolution) => Promise<void>;
}) {
  const [value, setValue] = useState("");
  return (
    <div className="action">
      <div className="meta">
        {action.type} · {action.responseChannel}
      </div>
      <div style={{ marginBottom: 8 }}>{action.prompt}</div>
      {action.type === "APPROVAL" && (
        <div className="row">
          <button onClick={() => void onResolve(action, { kind: "approval", decision: "allow" })}>
            Approve
          </button>
          <button
            className="danger"
            onClick={() =>
              void onResolve(action, {
                kind: "approval",
                decision: "deny",
                denyMessage: value || undefined,
              })
            }
          >
            Deny
          </button>
          <input
            className="text"
            placeholder="(optional) reason for denial"
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
        </div>
      )}
      {action.type === "INPUT" && (
        <div className="row">
          <input
            className="text"
            placeholder="Provide the requested value (e.g. an API key)"
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
          <button
            disabled={!value.trim()}
            onClick={() => void onResolve(action, { kind: "input", value: value.trim() })}
          >
            Submit
          </button>
        </div>
      )}
      {action.type === "MANUAL_TASK" && (
        <div className="row">
          <input
            className="text"
            placeholder="Note what you did"
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
          <button
            onClick={() =>
              void onResolve(action, { kind: "manual_task", note: value.trim() || "done" })
            }
          >
            Mark done
          </button>
        </div>
      )}
    </div>
  );
}

function Goals({ goals }: { goals: GoalView[] }) {
  return (
    <div className="panel">
      <h2>Goals &amp; Tasks</h2>
      {goals.length === 0 ? (
        <div className="empty">No goals yet. Send a directive above.</div>
      ) : (
        goals.map((g) => <GoalCard key={g.goal.id} view={g} />)
      )}
    </div>
  );
}

function GoalCard({ view }: { view: GoalView }) {
  const { goal, tasks, budget } = view;
  const pct = budget && budget.ceilingUsd > 0 ? Math.min(100, (budget.spentUsd / budget.ceilingUsd) * 100) : 0;
  const over = budget ? budget.spentUsd > budget.ceilingUsd : false;
  return (
    <div className="goal">
      <div className="row" style={{ justifyContent: "space-between" }}>
        <span className="directive-text">{goal.directive}</span>
        <span className={`badge ${goal.status}`}>{goal.status}</span>
      </div>
      {budget && (
        <div>
          <div className="budget-bar">
            <div className={`budget-fill ${over ? "over" : ""}`} style={{ width: `${pct}%` }} />
          </div>
          <div className="sub" style={{ fontSize: 12, color: "var(--muted)" }}>
            ${budget.spentUsd.toFixed(3)} / ${budget.ceilingUsd.toFixed(2)}
          </div>
        </div>
      )}
      {tasks.length === 0 ? (
        <div className="empty" style={{ fontSize: 12 }}>
          Awaiting decomposition…
        </div>
      ) : (
        tasks.map((t) => (
          <div className="task" key={t.id}>
            <span className={`badge ${t.status}`}>{t.status}</span>
            <span>{t.title}</span>
          </div>
        ))
      )}
    </div>
  );
}

function ActivityLog({ events }: { events: ActivityEvent[] }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.scrollTop = ref.current.scrollHeight;
  }, [events]);
  return (
    <div className="panel">
      <h2>Activity Log</h2>
      <div className="log" ref={ref}>
        {events.length === 0 ? (
          <div className="empty">No activity yet.</div>
        ) : (
          events.map((e) => (
            <div className="line" key={e.id}>
              <span className="type">{e.type}</span> {summarize(e)}
            </div>
          ))
        )}
      </div>
    </div>
  );
}

function summarize(e: ActivityEvent): string {
  const p = e.payload as Record<string, unknown> | null;
  if (!p) return "";
  if (e.type === "agent.message" && Array.isArray(p.content)) {
    const text = (p.content as Array<{ type?: string; text?: string }>)
      .filter((b) => b.type === "text")
      .map((b) => b.text ?? "")
      .join("");
    return text.slice(0, 160);
  }
  if (e.type === "agent.custom_tool_use") return String(p.name ?? "");
  if (e.type === "span.outcome_evaluation_end") return String(p.result ?? "");
  if (e.type === "session.error") {
    const err = p.error as { type?: string; message?: string } | undefined;
    return err ? `${err.type ?? "error"}: ${err.message ?? ""}` : "";
  }
  return "";
}

function Messages({ messages }: { messages: { id: string; role: string; content: string }[] }) {
  return (
    <div className="panel messages">
      <h2>Conversation</h2>
      {messages.length === 0 ? (
        <div className="empty">No messages yet.</div>
      ) : (
        messages.map((m) => (
          <div className="msg" key={m.id}>
            <div className={`who ${m.role}`}>{m.role}</div>
            <div>{m.content}</div>
          </div>
        ))
      )}
    </div>
  );
}
