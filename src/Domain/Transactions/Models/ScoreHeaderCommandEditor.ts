import type { Score, SectionDef } from "@/Domain/Music/Score/Types/ScoreAst";
import type { ScoreEditResult } from "../Interfaces/ScoreEditResult";
import type { ScoreCommand } from "../Types/ScoreCommand";

export class ScoreHeaderCommandEditor
{
  static setHeader(score: Score, command: Extract<ScoreCommand, { kind: "setHeader" }>): ScoreEditResult
  {
    const header = {
      ...score.header,
      ...(command.tempo === undefined ? {} : { tempo: command.tempo }),
      ...(command.keyTonic === undefined ? {} : { keyTonic: command.keyTonic }),
      ...(command.keyMode === undefined ? {} : { keyMode: command.keyMode }),
      ...(command.meterNum === undefined ? {} : { meterNum: command.meterNum }),
      ...(command.meterDen === undefined ? {} : { meterDen: command.meterDen }),
      ...(command.swing === undefined ? {} : { swing: command.swing }),
      ...(command.seed === undefined ? {} : { seed: command.seed }),
      ...(command.gen === undefined ? {} : { gen: command.gen }),
      ...(command.feel === undefined ? {} : { feel: command.feel }),
      ...(command.feelAmount === undefined ? {} : { feelAmount: command.feelAmount }),
    };

    return { score: { ...score, header }, changed: ["song"] };
  }

  static setSection(score: Score, command: Extract<ScoreCommand, { kind: "setSection" }>): ScoreEditResult
  {
    if (!score.form.some((entry) => entry.section === command.section)) {
      return { score, changed: [], error: `Section \`${command.section}\` is not in the form; add a form entry first.` };
    }

    const existing = score.sections.find((section) => section.name === command.section);
    const base: SectionDef = existing ?? { name: command.section, keyTonic: null, keyMode: null, tempo: null, meterNum: null, meterDen: null, line: 0 };

    const updated: SectionDef = {
      ...base,
      ...(command.keyTonic === undefined ? {} : { keyTonic: command.keyTonic }),
      ...(command.keyMode === undefined ? {} : { keyMode: command.keyMode }),
      ...(command.tempo === undefined ? {} : { tempo: command.tempo }),
      ...(command.meterNum === undefined ? {} : { meterNum: command.meterNum }),
      ...(command.meterDen === undefined ? {} : { meterDen: command.meterDen }),
    };

    const sections = existing === undefined ? [...score.sections, updated] : score.sections.map((section) => (section === existing ? updated : section));

    return { score: { ...score, sections }, changed: [`section@${command.section}`] };
  }
}
