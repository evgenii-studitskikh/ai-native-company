-- Slice 1 schema: the control plane's durable source of truth.
-- All timestamps are timestamptz; ids that we own are uuid; ids that Anthropic owns are text.

CREATE TABLE IF NOT EXISTS messages (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  role        text NOT NULL CHECK (role IN ('operator', 'owner')),
  content     text NOT NULL,
  goal_id     uuid,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS goals (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  directive   text NOT NULL,
  rubric      text NOT NULL,
  status      text NOT NULL DEFAULT 'pending'
              CHECK (status IN ('pending','in_progress','blocked','satisfied','failed','cancelled')),
  session_id  text,
  outcome_id  text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS tasks (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  goal_id        uuid NOT NULL REFERENCES goals(id) ON DELETE CASCADE,
  title          text NOT NULL,
  status         text NOT NULL DEFAULT 'queued'
                 CHECK (status IN ('queued','running','blocked','done','failed')),
  thread_id      text,
  parent_task_id uuid REFERENCES tasks(id) ON DELETE CASCADE,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS tasks_goal_id_idx ON tasks(goal_id);

-- Managed Agents we create once and reuse. One row per role.
CREATE TABLE IF NOT EXISTS agents (
  role               text PRIMARY KEY CHECK (role IN ('owner','builder')),
  anthropic_agent_id text NOT NULL,
  version            text NOT NULL,
  model              text NOT NULL,
  created_at         timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS sessions (
  session_id     text PRIMARY KEY,
  goal_id        uuid NOT NULL REFERENCES goals(id) ON DELETE CASCADE,
  environment_id text NOT NULL,
  status         text NOT NULL DEFAULT 'scheduled'
                 CHECK (status IN ('scheduled','running','idle','rescheduling','terminated')),
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sessions_goal_id_idx ON sessions(goal_id);

-- Append-only activity log, deduped by Anthropic event id.
CREATE TABLE IF NOT EXISTS events (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  anthropic_event_id  text NOT NULL UNIQUE,
  session_id          text NOT NULL,
  thread_id           text,
  type                text NOT NULL,
  payload             jsonb NOT NULL,
  created_at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS events_session_id_idx ON events(session_id, created_at);

-- The mandatory-action inbox.
CREATE TABLE IF NOT EXISTS actions (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  type              text NOT NULL CHECK (type IN ('APPROVAL','INPUT','MANUAL_TASK')),
  status            text NOT NULL DEFAULT 'open' CHECK (status IN ('open','resolved','expired')),
  goal_id           uuid NOT NULL REFERENCES goals(id) ON DELETE CASCADE,
  task_id           uuid REFERENCES tasks(id) ON DELETE SET NULL,
  prompt            text NOT NULL,
  session_id        text NOT NULL,
  thread_id         text,
  response_channel  text NOT NULL CHECK (response_channel IN ('tool_confirmation','custom_tool','budget')),
  tool_use_event_id text NOT NULL,
  options           jsonb,
  resolution        jsonb,
  created_at        timestamptz NOT NULL DEFAULT now(),
  resolved_at       timestamptz
);
CREATE INDEX IF NOT EXISTS actions_open_idx ON actions(status) WHERE status = 'open';

CREATE TABLE IF NOT EXISTS budgets (
  goal_id                uuid PRIMARY KEY REFERENCES goals(id) ON DELETE CASCADE,
  session_id             text,
  ceiling_usd            numeric(12,4) NOT NULL,
  spent_usd              numeric(12,4) NOT NULL DEFAULT 0,
  input_tokens           bigint NOT NULL DEFAULT 0,
  output_tokens          bigint NOT NULL DEFAULT 0,
  cache_read_tokens      bigint NOT NULL DEFAULT 0,
  cache_creation_tokens  bigint NOT NULL DEFAULT 0,
  updated_at             timestamptz NOT NULL DEFAULT now()
);
