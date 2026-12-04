import type { AgentProjectSkillResourceIndexEntry } from "./AgentProjectSkillResourceIndexEntry";

export interface AgentProjectSkillDocument
{
  readonly name: string;
  readonly description: string;
  readonly body: string;
  readonly resources: readonly AgentProjectSkillResourceIndexEntry[];
}
