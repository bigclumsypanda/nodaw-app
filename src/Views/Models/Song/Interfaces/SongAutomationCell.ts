import type { AutomationDef } from "@/Domain/Music/Score/Types/ScoreAst";

import type { SongAutomationDot } from "./SongAutomationDot";

export interface SongAutomationCell
{
  readonly line: AutomationDef | null;
  readonly dots: readonly SongAutomationDot[];
}
