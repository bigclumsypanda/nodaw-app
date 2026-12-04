import { AGENT_ID, AGENT_INSTRUCTIONS, DEFAULT_AGENT_STEP_LIMIT } from "../Config/AgentDefaults";
import { AGENT_TOOL_NAMES } from "../Config/AgentToolNames";
import type { ProjectAgentConfig } from "../Interfaces/ProjectAgentConfig";

export class AgentConfigFactory
{
  static create(): ProjectAgentConfig
  {
    return { mode: "music-assistant", agentId: AGENT_ID, instructions: AGENT_INSTRUCTIONS, toolNames: AGENT_TOOL_NAMES, stepLimit: DEFAULT_AGENT_STEP_LIMIT };
  }
}
