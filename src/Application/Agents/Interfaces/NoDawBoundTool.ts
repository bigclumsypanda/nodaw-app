import type { NoDawToolHandler } from "../Types/NoDawToolHandler";
import type { NoDawToolDefinition } from "./NoDawToolDefinition";

export interface NoDawBoundTool extends NoDawToolDefinition
{
  readonly handle: NoDawToolHandler;
}
