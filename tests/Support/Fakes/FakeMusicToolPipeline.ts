import { AgentToolSetFactory } from "@/Application/Agents/Tools/AgentToolSetFactory";
import { NoDawToolExecutorFactory } from "@/Application/Agents/Tools/NoDawToolExecutorFactory";
import type { NoDawAgentEvent } from "@/Application/Agents/Types/NoDawAgentEvent";
import type { AnalysisPort } from "@/Application/Ports/Interfaces/AnalysisPort";
import type { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";

export function fakeMusicToolPipeline(projectFiles: ProjectFileService, analysis?: AnalysisPort)
{
  const events: NoDawAgentEvent[] = [];

  const tools = AgentToolSetFactory.create({
    projectFiles,
    ...(analysis === undefined ? {} : { analysis }),
  });

  const executor = NoDawToolExecutorFactory.create(tools, {
    contextKey: "test",
    isCurrent: () => true,
    getStepNumber: () => 1,
    emit: (event) => events.push(event),
    createBase: () => ({ agentId: "nodaw-assistant", mode: "music-assistant", contextKey: "test", turnId: "turn-1" }),
  });

  return { executor, events };
}
