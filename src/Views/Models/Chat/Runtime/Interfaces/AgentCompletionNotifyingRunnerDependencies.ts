import type { ProjectAgentRunner } from "@/Application/Agents/Interfaces/ProjectAgentRunner";

import type { AgentCompletionAnnouncer } from "./AgentCompletionAnnouncer";

export interface AgentCompletionNotifyingRunnerDependencies
{
  readonly inner: ProjectAgentRunner;
  readonly announcer: AgentCompletionAnnouncer;
}
