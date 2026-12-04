import type { McpServerExposure } from "@/Application/Ports/Types/McpServerExposure";

export interface McpServerPreference
{
  readonly exposure: McpServerExposure;
  readonly port: number;
  readonly autoStart: boolean;
  // Absent in older settings, meaning every tool is on.
  readonly disabledTools?: readonly string[];
}
