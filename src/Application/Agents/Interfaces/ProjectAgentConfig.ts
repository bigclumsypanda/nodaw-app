export interface ProjectAgentConfig
{
  readonly mode: "music-assistant";
  readonly agentId: string;
  readonly instructions: string;
  readonly toolNames: readonly string[];
  readonly stepLimit: number;
}
