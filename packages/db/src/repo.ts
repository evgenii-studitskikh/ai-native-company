import type {
  Action,
  ActionResolution,
  ActionType,
  ActivityEvent,
  AgentRecord,
  Budget,
  Goal,
  GoalStatus,
  Message,
  ModelUsage,
  SessionRecord,
  SessionStatus,
  Task,
  TaskStatus,
} from "@anc/shared";
import type { Pool } from "pg";
import { getPool } from "./pool";

// --- Row shapes (snake_case, as returned by pg) ---

interface MessageRow {
  id: string;
  role: "operator" | "owner";
  content: string;
  goal_id: string | null;
  created_at: Date;
}
interface GoalRow {
  id: string;
  directive: string;
  rubric: string;
  status: GoalStatus;
  session_id: string | null;
  outcome_id: string | null;
  created_at: Date;
  updated_at: Date;
}
interface TaskRow {
  id: string;
  goal_id: string;
  title: string;
  status: TaskStatus;
  thread_id: string | null;
  parent_task_id: string | null;
  created_at: Date;
  updated_at: Date;
}
interface AgentRow {
  role: "owner" | "builder";
  anthropic_agent_id: string;
  version: string;
  model: string;
  created_at: Date;
}
interface SessionRow {
  session_id: string;
  goal_id: string;
  environment_id: string;
  status: SessionStatus;
  created_at: Date;
  updated_at: Date;
}
interface EventRow {
  id: string;
  anthropic_event_id: string;
  session_id: string;
  thread_id: string | null;
  type: string;
  payload: unknown;
  created_at: Date;
}
interface ActionRow {
  id: string;
  type: ActionType;
  status: Action["status"];
  goal_id: string;
  task_id: string | null;
  prompt: string;
  session_id: string;
  thread_id: string | null;
  response_channel: Action["responseChannel"];
  tool_use_event_id: string;
  options: string[] | null;
  resolution: ActionResolution | null;
  created_at: Date;
  resolved_at: Date | null;
}
interface BudgetRow {
  goal_id: string;
  session_id: string | null;
  ceiling_usd: string;
  spent_usd: string;
  input_tokens: string;
  output_tokens: string;
  cache_read_tokens: string;
  cache_creation_tokens: string;
  updated_at: Date;
}

// --- Mappers ---

const iso = (d: Date): string => d.toISOString();

const toMessage = (r: MessageRow): Message => ({
  id: r.id,
  role: r.role,
  content: r.content,
  goalId: r.goal_id,
  createdAt: iso(r.created_at),
});
const toGoal = (r: GoalRow): Goal => ({
  id: r.id,
  directive: r.directive,
  rubric: r.rubric,
  status: r.status,
  sessionId: r.session_id,
  outcomeId: r.outcome_id,
  createdAt: iso(r.created_at),
  updatedAt: iso(r.updated_at),
});
const toTask = (r: TaskRow): Task => ({
  id: r.id,
  goalId: r.goal_id,
  title: r.title,
  status: r.status,
  threadId: r.thread_id,
  parentTaskId: r.parent_task_id,
  createdAt: iso(r.created_at),
  updatedAt: iso(r.updated_at),
});
const toAgent = (r: AgentRow): AgentRecord => ({
  role: r.role,
  anthropicAgentId: r.anthropic_agent_id,
  version: r.version,
  model: r.model,
  createdAt: iso(r.created_at),
});
const toSession = (r: SessionRow): SessionRecord => ({
  sessionId: r.session_id,
  goalId: r.goal_id,
  environmentId: r.environment_id,
  status: r.status,
  createdAt: iso(r.created_at),
  updatedAt: iso(r.updated_at),
});
const toEvent = (r: EventRow): ActivityEvent => ({
  id: r.id,
  anthropicEventId: r.anthropic_event_id,
  sessionId: r.session_id,
  threadId: r.thread_id,
  type: r.type,
  payload: r.payload,
  createdAt: iso(r.created_at),
});
const toAction = (r: ActionRow): Action => ({
  id: r.id,
  type: r.type,
  status: r.status,
  goalId: r.goal_id,
  taskId: r.task_id,
  prompt: r.prompt,
  sessionId: r.session_id,
  threadId: r.thread_id,
  responseChannel: r.response_channel,
  toolUseEventId: r.tool_use_event_id,
  options: r.options,
  resolution: r.resolution,
  createdAt: iso(r.created_at),
  resolvedAt: r.resolved_at ? iso(r.resolved_at) : null,
});
const toBudget = (r: BudgetRow): Budget => ({
  goalId: r.goal_id,
  sessionId: r.session_id,
  ceilingUsd: Number(r.ceiling_usd),
  spentUsd: Number(r.spent_usd),
  inputTokens: Number(r.input_tokens),
  outputTokens: Number(r.output_tokens),
  cacheReadTokens: Number(r.cache_read_tokens),
  cacheCreationTokens: Number(r.cache_creation_tokens),
  updatedAt: iso(r.updated_at),
});

/**
 * Typed access layer over Postgres. All control-plane persistence goes through here so SQL stays
 * in one place and the worker/web deal only in domain types.
 */
export class Repo {
  constructor(private readonly pool: Pool = getPool()) {}

  // --- messages ---

  async addMessage(role: Message["role"], content: string, goalId: string | null): Promise<Message> {
    const { rows } = await this.pool.query<MessageRow>(
      `INSERT INTO messages (role, content, goal_id) VALUES ($1,$2,$3) RETURNING *`,
      [role, content, goalId],
    );
    return toMessage(rows[0]!);
  }

  async listMessages(): Promise<Message[]> {
    const { rows } = await this.pool.query<MessageRow>(
      `SELECT * FROM messages ORDER BY created_at ASC`,
    );
    return rows.map(toMessage);
  }

  // --- goals ---

  async createGoal(directive: string, rubric: string): Promise<Goal> {
    const { rows } = await this.pool.query<GoalRow>(
      `INSERT INTO goals (directive, rubric) VALUES ($1,$2) RETURNING *`,
      [directive, rubric],
    );
    return toGoal(rows[0]!);
  }

  async getGoal(id: string): Promise<Goal | null> {
    const { rows } = await this.pool.query<GoalRow>(`SELECT * FROM goals WHERE id = $1`, [id]);
    return rows[0] ? toGoal(rows[0]) : null;
  }

  async listGoals(): Promise<Goal[]> {
    const { rows } = await this.pool.query<GoalRow>(`SELECT * FROM goals ORDER BY created_at DESC`);
    return rows.map(toGoal);
  }

  async setGoalStatus(id: string, status: GoalStatus): Promise<void> {
    await this.pool.query(`UPDATE goals SET status = $2, updated_at = now() WHERE id = $1`, [
      id,
      status,
    ]);
  }

  async setGoalSession(id: string, sessionId: string): Promise<void> {
    await this.pool.query(`UPDATE goals SET session_id = $2, updated_at = now() WHERE id = $1`, [
      id,
      sessionId,
    ]);
  }

  async setGoalOutcome(id: string, outcomeId: string): Promise<void> {
    await this.pool.query(`UPDATE goals SET outcome_id = $2, updated_at = now() WHERE id = $1`, [
      id,
      outcomeId,
    ]);
  }

  // --- tasks ---

  async createTask(input: {
    goalId: string;
    title: string;
    threadId?: string | null;
    parentTaskId?: string | null;
  }): Promise<Task> {
    const { rows } = await this.pool.query<TaskRow>(
      `INSERT INTO tasks (goal_id, title, thread_id, parent_task_id)
       VALUES ($1,$2,$3,$4) RETURNING *`,
      [input.goalId, input.title, input.threadId ?? null, input.parentTaskId ?? null],
    );
    return toTask(rows[0]!);
  }

  async setTaskStatus(id: string, status: TaskStatus): Promise<void> {
    await this.pool.query(`UPDATE tasks SET status = $2, updated_at = now() WHERE id = $1`, [
      id,
      status,
    ]);
  }

  async setTaskThread(id: string, threadId: string): Promise<void> {
    await this.pool.query(`UPDATE tasks SET thread_id = $2, updated_at = now() WHERE id = $1`, [
      id,
      threadId,
    ]);
  }

  async listTasksByGoal(goalId: string): Promise<Task[]> {
    const { rows } = await this.pool.query<TaskRow>(
      `SELECT * FROM tasks WHERE goal_id = $1 ORDER BY created_at ASC`,
      [goalId],
    );
    return rows.map(toTask);
  }

  async findTaskByThread(threadId: string): Promise<Task | null> {
    const { rows } = await this.pool.query<TaskRow>(`SELECT * FROM tasks WHERE thread_id = $1`, [
      threadId,
    ]);
    return rows[0] ? toTask(rows[0]) : null;
  }

  // --- agents (create-once registry) ---

  async getAgent(role: AgentRecord["role"]): Promise<AgentRecord | null> {
    const { rows } = await this.pool.query<AgentRow>(`SELECT * FROM agents WHERE role = $1`, [role]);
    return rows[0] ? toAgent(rows[0]) : null;
  }

  async saveAgent(rec: Omit<AgentRecord, "createdAt">): Promise<AgentRecord> {
    const { rows } = await this.pool.query<AgentRow>(
      `INSERT INTO agents (role, anthropic_agent_id, version, model)
       VALUES ($1,$2,$3,$4)
       ON CONFLICT (role) DO UPDATE
         SET anthropic_agent_id = EXCLUDED.anthropic_agent_id,
             version = EXCLUDED.version,
             model = EXCLUDED.model
       RETURNING *`,
      [rec.role, rec.anthropicAgentId, rec.version, rec.model],
    );
    return toAgent(rows[0]!);
  }

  // --- sessions ---

  async createSession(input: {
    sessionId: string;
    goalId: string;
    environmentId: string;
  }): Promise<SessionRecord> {
    const { rows } = await this.pool.query<SessionRow>(
      `INSERT INTO sessions (session_id, goal_id, environment_id) VALUES ($1,$2,$3) RETURNING *`,
      [input.sessionId, input.goalId, input.environmentId],
    );
    return toSession(rows[0]!);
  }

  async setSessionStatus(sessionId: string, status: SessionStatus): Promise<void> {
    await this.pool.query(
      `UPDATE sessions SET status = $2, updated_at = now() WHERE session_id = $1`,
      [sessionId, status],
    );
  }

  async getSession(sessionId: string): Promise<SessionRecord | null> {
    const { rows } = await this.pool.query<SessionRow>(
      `SELECT * FROM sessions WHERE session_id = $1`,
      [sessionId],
    );
    return rows[0] ? toSession(rows[0]) : null;
  }

  // --- events (append-only, deduped) ---

  /** Insert an event; returns true if newly inserted, false if it was a duplicate. */
  async insertEventIfNew(input: {
    anthropicEventId: string;
    sessionId: string;
    threadId: string | null;
    type: string;
    payload: unknown;
  }): Promise<boolean> {
    const { rowCount } = await this.pool.query(
      `INSERT INTO events (anthropic_event_id, session_id, thread_id, type, payload)
       VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (anthropic_event_id) DO NOTHING`,
      [input.anthropicEventId, input.sessionId, input.threadId, input.type, input.payload],
    );
    return (rowCount ?? 0) > 0;
  }

  async listEventsBySession(sessionId: string, limit = 200): Promise<ActivityEvent[]> {
    const { rows } = await this.pool.query<EventRow>(
      `SELECT * FROM events WHERE session_id = $1 ORDER BY created_at ASC LIMIT $2`,
      [sessionId, limit],
    );
    return rows.map(toEvent);
  }

  async listRecentEvents(limit = 100): Promise<ActivityEvent[]> {
    const { rows } = await this.pool.query<EventRow>(
      `SELECT * FROM events ORDER BY created_at DESC LIMIT $1`,
      [limit],
    );
    return rows.map(toEvent).reverse();
  }

  // --- actions (mandatory-action inbox) ---

  async createAction(input: {
    type: ActionType;
    goalId: string;
    taskId: string | null;
    prompt: string;
    sessionId: string;
    threadId: string | null;
    responseChannel: Action["responseChannel"];
    toolUseEventId: string;
    options?: string[] | null;
  }): Promise<Action> {
    const { rows } = await this.pool.query<ActionRow>(
      `INSERT INTO actions
         (type, goal_id, task_id, prompt, session_id, thread_id, response_channel, tool_use_event_id, options)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
      [
        input.type,
        input.goalId,
        input.taskId,
        input.prompt,
        input.sessionId,
        input.threadId,
        input.responseChannel,
        input.toolUseEventId,
        input.options ? JSON.stringify(input.options) : null,
      ],
    );
    return toAction(rows[0]!);
  }

  async getAction(id: string): Promise<Action | null> {
    const { rows } = await this.pool.query<ActionRow>(`SELECT * FROM actions WHERE id = $1`, [id]);
    return rows[0] ? toAction(rows[0]) : null;
  }

  async listOpenActions(): Promise<Action[]> {
    const { rows } = await this.pool.query<ActionRow>(
      `SELECT * FROM actions WHERE status = 'open' ORDER BY created_at ASC`,
    );
    return rows.map(toAction);
  }

  /**
   * Resolve an action — but only if it is still open (guards against double-resolve). Returns the
   * updated action, or null if it was not open.
   */
  async resolveAction(id: string, resolution: ActionResolution): Promise<Action | null> {
    const { rows } = await this.pool.query<ActionRow>(
      `UPDATE actions
         SET status = 'resolved', resolution = $2, resolved_at = now()
       WHERE id = $1 AND status = 'open'
       RETURNING *`,
      [id, JSON.stringify(resolution)],
    );
    return rows[0] ? toAction(rows[0]) : null;
  }

  // --- budgets ---

  async initBudget(goalId: string, ceilingUsd: number): Promise<Budget> {
    const { rows } = await this.pool.query<BudgetRow>(
      `INSERT INTO budgets (goal_id, ceiling_usd) VALUES ($1,$2)
       ON CONFLICT (goal_id) DO UPDATE SET ceiling_usd = EXCLUDED.ceiling_usd
       RETURNING *`,
      [goalId, ceilingUsd],
    );
    return toBudget(rows[0]!);
  }

  async setBudgetSession(goalId: string, sessionId: string): Promise<void> {
    await this.pool.query(
      `UPDATE budgets SET session_id = $2, updated_at = now() WHERE goal_id = $1`,
      [goalId, sessionId],
    );
  }

  /** Atomically add one model request's usage + cost to a goal's budget; returns the new total. */
  async addUsage(goalId: string, usage: ModelUsage, costUsd: number): Promise<Budget> {
    const { rows } = await this.pool.query<BudgetRow>(
      `UPDATE budgets SET
         spent_usd = spent_usd + $2,
         input_tokens = input_tokens + $3,
         output_tokens = output_tokens + $4,
         cache_read_tokens = cache_read_tokens + $5,
         cache_creation_tokens = cache_creation_tokens + $6,
         updated_at = now()
       WHERE goal_id = $1
       RETURNING *`,
      [
        goalId,
        costUsd,
        usage.input_tokens,
        usage.output_tokens,
        usage.cache_read_input_tokens,
        usage.cache_creation_input_tokens,
      ],
    );
    return toBudget(rows[0]!);
  }

  async raiseCeiling(goalId: string, newCeilingUsd: number): Promise<void> {
    await this.pool.query(
      `UPDATE budgets SET ceiling_usd = $2, updated_at = now() WHERE goal_id = $1`,
      [goalId, newCeilingUsd],
    );
  }

  async getBudget(goalId: string): Promise<Budget | null> {
    const { rows } = await this.pool.query<BudgetRow>(`SELECT * FROM budgets WHERE goal_id = $1`, [
      goalId,
    ]);
    return rows[0] ? toBudget(rows[0]) : null;
  }
}
