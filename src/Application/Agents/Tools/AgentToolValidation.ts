import type { NoDawToolDefinition } from "../Interfaces/NoDawToolDefinition";
import type { NoDawToolHints } from "../Interfaces/NoDawToolHints";
import type { NoDawToolHandler } from "../Types/NoDawToolHandler";
import type { NoDawToolInput } from "../Types/NoDawToolInput";
import type { NoDawToolOutcome } from "../Types/NoDawToolOutcome";
import { AgentToolInputGuard } from "./AgentToolInputGuard";

export class AgentToolValidation
{
  static nonEmptyString(value: unknown): value is string
  {
    return typeof value === "string" && value.trim().length > 0;
  }

  static defineReadTool<Name extends string>(definition: {
    readonly name: Name;
    readonly description: string;
    readonly inputSchema: Record<string, unknown>;
    readonly validateFields: (input: Record<string, unknown>) => string | null;
    readonly hints?: NoDawToolHints;
  }): NoDawToolDefinition & { readonly name: Name }
  {
    return {
      name: definition.name,
      kind: "read",
      description: definition.description,
      inputSchema: definition.inputSchema,
      ...(definition.hints === undefined ? {} : { hints: definition.hints }),
      validate(input)
      {
        const record = AgentToolInputGuard.validateRecord(definition.name, input);

        if (typeof record === "string") {
          return AgentToolInputGuard.fail(record);
        }

        const properties = definition.inputSchema["properties"];

        if (typeof properties === "object" && properties !== null && Object.keys(record).some((key) => !(key in properties))) {
          return AgentToolInputGuard.fail(`${definition.name}: unknown field`);
        }

        const error = definition.validateFields(record);

        return error === null ? { ok: true, value: record } : AgentToolInputGuard.fail(`${definition.name}: ${error}`);
      },
    };
  }

  static syncHandler(handler: (input: NoDawToolInput) => NoDawToolOutcome): NoDawToolHandler
  {
    return (input) => Promise.resolve(handler(input));
  }

  static defineMutationTool<Name extends string>(definition: {
    readonly name: Name;
    readonly description: string;
    readonly inputSchema: Record<string, unknown>;
    readonly validateFields: (input: Record<string, unknown>) => string | null;
    readonly hints?: NoDawToolHints;
  }): NoDawToolDefinition & { readonly name: Name }
  {
    return {
      ...AgentToolValidation.defineReadTool(definition),
      kind: "mutation",
    };
  }

  static objectSchema(properties: Record<string, unknown>, required: readonly string[] = []): Record<string, unknown>
  {
    return { type: "object", properties, required: [...required], additionalProperties: false };
  }
}
