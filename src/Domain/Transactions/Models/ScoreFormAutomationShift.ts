import type { AutomationDef, FormEntry } from "@/Domain/Music/Score/Types/ScoreAst";

export class ScoreFormAutomationShift
{
  static inserted(lines: readonly AutomationDef[], inserted: FormEntry): AutomationDef[]
  {
    return lines.map((line) => {
      if (inserted.variant !== null || line.section !== inserted.section || line.occurrence === null || line.occurrence < inserted.occurrence) {
        return line;
      }

      return { ...line, occurrence: line.occurrence + 1 };
    });
  }

  static removed(lines: readonly AutomationDef[], entry: FormEntry, sectionGone: boolean): AutomationDef[]
  {
    if (sectionGone) {
      return lines.filter((line) => line.section !== entry.section);
    }

    if (entry.variant !== null) {
      return [...lines];
    }

    return lines.flatMap((line) => {
      if (line.section !== entry.section || line.occurrence === null || line.occurrence < entry.occurrence) {
        return [line];
      }

      return line.occurrence === entry.occurrence ? [] : [{ ...line, occurrence: line.occurrence - 1 }];
    });
  }

  static hasOverrides(lines: readonly AutomationDef[], section: string): boolean
  {
    return lines.some((line) => line.section === section && line.occurrence !== null);
  }
}
