import type { NoDawToolKind } from "../Types/NoDawToolKind";
import type { NoDawToolValidation } from "../Types/NoDawToolValidation";
import type { NoDawToolHints } from "./NoDawToolHints";

export interface NoDawToolDefinition
{
  readonly name: string;
  readonly kind: NoDawToolKind;
  readonly description: string;
  readonly inputSchema: Record<string, unknown>;
  readonly hints?: NoDawToolHints;
  readonly validate: (input: unknown) => NoDawToolValidation;
}
