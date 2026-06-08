# AI-Native Company — Slice 1 ("The Spine")

An autonomous, self-operating company. A top-level **Owner** agent takes high-level directives,
decomposes them into work, delegates to specialized sub-agents, and escalates to the human operator
only when it must (provide a credential, approve a spend/deploy, perform a real-world action).
Everything is observable through a live dashboard.

This repository is **Slice 1**: the spine. It proves the whole human-in-the-loop loop end-to-end —
directive → decomposition → a real sub-agent doing real sandboxed work → a mandatory-action inbox
(APPROVAL + INPUT) → a budget gate → resume → a live dashboard — **without** real deploys, real
spending, Business Ops, product import, or multi-tenancy. Those are later slices.

## Architecture

- **Agent substrate:** [Claude Managed Agents](https://platform.claude.com/docs/en/managed-agents/overview)
  (Anthropic-hosted). Anthropic runs the agent loop and provisions an isolated sandbox container
  per session. We use its built-in primitives: multi-agent coordinator, `always_ask` permission
  policy (our APPROVAL gate), custom tools (our INPUT / MANUAL_TASK items), outcomes (goal
  grading), and webhooks (live dashboard updates).
- **Our app (dockerized, TypeScript):** the durable **control plane** — Owner orchestration logic,
  goals/tasks/budgets, Postgres source-of-truth, and the dashboard.

```
apps/web        Next.js dashboard + API/BFF + webhook handler
apps/worker     Orchestrator: drives Managed Agents sessions, ingests events,
                enforces budget, runs the Owner tick
packages/shared Domain types (Goal, Task, Action, events) — the vocabulary
packages/db     Postgres schema, migrations, typed access layer
packages/agents Anthropic Managed Agents adapter + agent/tool definitions
                (all volatile beta API is isolated here)
```

## Quick start

```sh
cp .env.example .env        # set ANTHROPIC_API_KEY (+ webhook signing key)
pnpm install
docker compose up           # db + web + worker
# open http://localhost:3000 and send: "Start the manga-generator project."
```

Without Docker, run the pieces locally against the containerized Postgres (published on host port
**5433** to avoid clashing with a local Postgres on 5432):

```sh
docker compose up -d db
export DATABASE_URL=postgres://anc:anc@localhost:5433/anc
pnpm db:migrate
pnpm dev:web      # dashboard + API (no Anthropic key needed for directives/state)
pnpm dev:worker   # drives Managed Agents — needs ANTHROPIC_API_KEY
```

## Verifying the spine

See the acceptance scenario and verification steps in
`.claude/plans/i-want-to-create-fizzy-hamming.md`.

```sh
pnpm typecheck
pnpm test
```
