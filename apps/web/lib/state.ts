import type { Action, ActivityEvent, Budget, Goal, Message, Task } from "@anc/shared";

/** Everything one goal needs to render in the dashboard. */
export interface GoalView {
  goal: Goal;
  tasks: Task[];
  budget: Budget | null;
}

/** The full dashboard snapshot returned by GET /api/state and polled by the client. */
export interface DashboardState {
  goals: GoalView[];
  openActions: Action[];
  recentEvents: ActivityEvent[];
  messages: Message[];
}
