import type { AgentToolExecutionHooks } from "../Interfaces/AgentToolExecutionHooks";
import type { NoDawBoundTool } from "../Interfaces/NoDawBoundTool";

export class MutationInputEnricher
{
  static enrich(definition: NoDawBoundTool, input: unknown, hooks: Pick<AgentToolExecutionHooks, "scoreRevision">): unknown
  {
    const properties = definition.inputSchema["properties"];
    const takesRevision = typeof properties === "object" && properties !== null && "revision" in properties;

    if (definition.kind !== "mutation" || !takesRevision || typeof input !== "object" || input === null || Array.isArray(input)) {
      return input;
    }

    const record = input as Readonly<Record<string, unknown>>;
    const revision = record["revision"] === undefined ? hooks.scoreRevision?.() ?? null : null;

    return revision === null ? input : { ...record, revision };
  }
}
