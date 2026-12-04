import { AUTOMATION_LIMITS } from "@/Domain/Music/Score/Config/AutomationTargets";
import { FxChainTarget } from "@/Domain/Music/Score/Models/FxChainTarget";
import { ScoreAutomationChecks } from "@/Domain/Music/Score/Models/ScoreAutomationChecks";
import { ScoreAutomationParser } from "@/Domain/Music/Score/Models/ScoreAutomationParser";
import type { AutomationDef, Score } from "@/Domain/Music/Score/Types/ScoreAst";
import type { ScoreEditResult } from "../Interfaces/ScoreEditResult";
import type { ScoreCommand } from "../Types/ScoreCommand";

export class ScoreAutomationCommandEditor
{
  static validate(score: Score, command: Extract<ScoreCommand, { kind: "setAutomation" }>): string | null
  {
    const { lane } = command;
    const isTrack = score.tracks.some((track) => track.name === lane.track) || score.layers.some((layer) => layer.name === lane.track);
    const isMix = FxChainTarget.of(lane.track)?.kind === "bus" || FxChainTarget.of(lane.track)?.kind === "master";

    if (!isTrack && !isMix) {
      return `Automation track \`${lane.track}\` is not a track, layer, bus (\`bus:drums\`) or the master.`;
    }

    if (!score.form.some((entry) => entry.section === lane.section)) {
      return `Section \`${lane.section}\` is not in the form.`;
    }

    const occurrences = score.form.filter((entry) => entry.section === lane.section && entry.variant === null).length;

    if (lane.occurrence !== null && lane.occurrence > occurrences) {
      return `Section \`${lane.section}\` occurs ${occurrences} time(s) without a variant; there is no #${lane.occurrence}.`;
    }

    const replaces = score.automation.some((line) => line.track === lane.track && line.target === lane.target && line.section === lane.section && line.occurrence === lane.occurrence);

    if (!replaces && score.automation.length >= AUTOMATION_LIMITS.maxLines) {
      return `A song holds at most ${AUTOMATION_LIMITS.maxLines} automation lines.`;
    }

    const bars = Math.min(...score.form.filter((entry) => entry.section === lane.section).map((entry) => entry.bars));
    const beats = score.sections.find((section) => section.name === lane.section)?.meterNum ?? score.header.meterNum;
    const beyond = lane.points.find((point) => point.bar !== null && (point.bar > bars || point.beat > beats));

    if (beyond !== undefined) {
      return `Section \`${lane.section}\` has ${bars} bars of ${beats} beats; a point sits at ${beyond.bar}.${beyond.beat}.`;
    }

    const lanes: AutomationDef[] = [];
    const diagnostics: Parameters<typeof ScoreAutomationParser.parse>[3] = [];

    ScoreAutomationParser.parse(ScoreAutomationParser.print({ ...lane, line: 0 }), 0, lanes, diagnostics);
    ScoreAutomationChecks.check(lanes, score.effects, score.macros, diagnostics);

    return diagnostics[0]?.message ?? null;
  }

  static setAutomation(score: Score, command: Extract<ScoreCommand, { kind: "setAutomation" }>): ScoreEditResult
  {
    const lane: AutomationDef = { ...command.lane, line: 0 };

    const same = (candidate: AutomationDef): boolean =>
      candidate.track === lane.track && candidate.target === lane.target && candidate.section === lane.section && candidate.occurrence === lane.occurrence;

    const existing = score.automation.find(same);

    if (existing !== undefined && ScoreAutomationParser.print(existing) === ScoreAutomationParser.print(lane)) {
      return { score, changed: [] };
    }

    const automation = existing === undefined ? [...score.automation, lane] : score.automation.map((candidate) => (candidate === existing ? lane : candidate));

    return { score: { ...score, automation }, changed: [ScoreAutomationCommandEditor.address(lane)] };
  }

  static removeAutomation(score: Score, command: Extract<ScoreCommand, { kind: "removeAutomation" }>): ScoreEditResult
  {
    const matches = (lane: AutomationDef): boolean =>
      lane.track === command.track
      && (command.target === null || lane.target === command.target)
      && (command.section === null || lane.section === command.section)
      && (command.occurrence === null || lane.occurrence === command.occurrence);

    const removed = score.automation.filter(matches);

    if (removed.length === 0) {
      return { score, changed: [], error: `No automation of \`${command.track}\` matches.` };
    }

    return { score: { ...score, automation: score.automation.filter((lane) => !matches(lane)) }, changed: removed.map((lane) => ScoreAutomationCommandEditor.address(lane)) };
  }

  static address(lane: Pick<AutomationDef, "track" | "target" | "section" | "occurrence">): string
  {
    return `auto@${lane.track}.${lane.target}@${lane.section}${lane.occurrence === null ? "" : `#${lane.occurrence}`}`;
  }
}
