import type { AgentInquiries } from "@/Application/Agents/Models/AgentInquiries";
import type { PiModelRuntime } from "@/Application/Agents/Pi/Interfaces/PiModelRuntime";

import type { ProjectAgentRuntimeDependencies } from "./ProjectAgentRuntimeDependencies";

export interface PiProjectAgentRunnerDependencies extends ProjectAgentRuntimeDependencies
{
  readonly piModelRuntime: PiModelRuntime;
  readonly inquiries?: AgentInquiries;
}
