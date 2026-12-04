import { AUTOMATION_LIMITS, AUTOMATION_LINE_HINT, AUTOMATION_MIX_TARGETS, AUTOMATION_TARGET_RANGES } from "../../Score/Config/AutomationTargets";
import { FX_BUS_PREFIX, FX_CHAIN_BUSES } from "../../Score/Config/FxKinds";
import { ScoreLineReader } from "../../Score/Models/ScoreLineReader";
import type { AutomationDef, AutomationPointDef, ScoreDiagnostic } from "../../Score/Types/ScoreAst";
import { AutomationRanges } from "./AutomationRanges";
import { FxChainTarget } from "./FxChainTarget";
import { FxParamTarget } from "./FxParamTarget";

export class ScoreAutomationParser
{
  static parse(stripped: string, line: number, lanes: AutomationDef[], diagnostics: ScoreDiagnostic[]): void
  {
    const tokens = ScoreLineReader.tokenize(stripped).slice(1);

    const fail = (message: string): void => {
      diagnostics.push(ScoreLineReader.fail(line, 1, "syntax", message, AUTOMATION_LINE_HINT));
    };

    if (lanes.length >= AUTOMATION_LIMITS.maxLines) {
      fail(`At most ${AUTOMATION_LIMITS.maxLines} automation lines per song.`);

      return;
    }

    const head = tokens[0] ?? "";
    const dot = head.indexOf(".");

    if (dot <= 0 || dot === head.length - 1) {
      fail("An automation line starts with `<track>.<target>`.");

      return;
    }

    const track = head.slice(0, dot);
    const target = head.slice(dot + 1);
    const owner = FxChainTarget.of(track);
    const mix = owner !== null && owner.kind !== "track";
    const range = ScoreAutomationParser.range(target, mix);

    if (owner === null) {
      fail(`\`${track}\` is not a track, a bus (${FX_CHAIN_BUSES.map((bus) => `${FX_BUS_PREFIX}${bus}`).join(", ")}) or the master.`);

      return;
    }

    if (range === undefined || (FxParamTarget.is(target) && FxParamTarget.parse(target) === null)) {
      fail(`Unknown automation target \`${target}\`; use ${Object.keys(AUTOMATION_TARGET_RANGES).join(", ")}, an effect parameter \`fx.<slot>.<param>\` or a macro of the track.`);

      return;
    }

    if (mix && !FxParamTarget.is(target) && !AUTOMATION_MIX_TARGETS.includes(target)) {
      fail(`A line of \`${track}\` moves ${AUTOMATION_MIX_TARGETS.join(", ")} or an effect of its chain, \`fx.<slot>.<param>\`.`);

      return;
    }

    const address = tokens[1] ?? "";
    const hash = address.indexOf("#");
    const section = hash === -1 ? address : address.slice(0, hash);
    const occurrence = hash === -1 ? null : Number(address.slice(hash + 1));

    if (section === "" || (occurrence !== null && (!Number.isInteger(occurrence) || occurrence < 1))) {
      fail("An automation line names its section, e.g. `chorus` or `chorus#2`.");

      return;
    }

    let shape: AutomationDef["shape"] = null;
    const words: string[] = [];

    for (const token of tokens.slice(2)) {
      if (token.startsWith("shape=")) {
        const value = token.slice("shape=".length);

        if (value !== "linear" && value !== "exp") {
          fail("`shape=` is `linear` or `exp`.");

          return;
        }

        shape = value;
      } else {
        words.push(token);
      }
    }

    const points = ScoreAutomationParser.points(words);

    if (typeof points === "string") {
      fail(points);

      return;
    }

    const outside = points.find((point) => point.value < range[0] || point.value > range[1]);

    if (outside !== undefined) {
      fail(`\`${target}\` values lie within ${range[0]}..${range[1]}; got ${outside.value}.`);

      return;
    }

    lanes.push({ track, target, section, occurrence, points, shape, line });
  }

  private static range(target: string, mix: boolean): readonly [number, number] | undefined
  {
    if (FxParamTarget.is(target)) {
      return [-Infinity, Infinity];
    }

    return !mix && AutomationRanges.isMacro(target) ? [0, 1] : AUTOMATION_TARGET_RANGES[target];
  }

  static print(lane: AutomationDef): string
  {
    const address = lane.occurrence === null ? lane.section : `${lane.section}#${lane.occurrence}`;
    const [first, second] = lane.points;
    const ramp = lane.points.length === 2 && first !== undefined && second !== undefined && first.bar === 1 && first.beat === 1 && second.bar === null;

    const values = ramp ? `${ScoreAutomationParser.number(first.value)} -> ${ScoreAutomationParser.number(second.value)}` : ScoreAutomationParser.pointList(lane);

    const shape = lane.shape === null ? "" : ` shape=${lane.shape}`;

    return `auto ${lane.track}.${lane.target} ${address} ${values}${shape}`;
  }

  private static pointList(lane: AutomationDef): string
  {
    return lane.points.map((point) => `${ScoreAutomationParser.number(point.value)}@${ScoreAutomationParser.position(point)}`).join(" ");
  }

  private static points(words: readonly string[]): AutomationPointDef[] | string
  {
    if (words.length === 3 && words[1] === "->") {
      const from = Number(words[0]);
      const to = Number(words[2]);

      if (!Number.isFinite(from) || !Number.isFinite(to)) {
        return "A ramp is two numbers: `<from> -> <to>`.";
      }

      return [{ bar: 1, beat: 1, value: from }, { bar: null, beat: 1, value: to }];
    }

    if (words.length === 0) {
      return "An automation line needs values.";
    }

    if (words.length > AUTOMATION_LIMITS.maxPointsPerLine) {
      return `At most ${AUTOMATION_LIMITS.maxPointsPerLine} points per line.`;
    }

    const points: AutomationPointDef[] = [];

    for (const word of words) {
      const at = word.indexOf("@");
      const value = Number(at === -1 ? word : word.slice(0, at));

      if (at === -1 || !Number.isFinite(value)) {
        return `Point \`${word}\` is not \`<value>@<bar>[.<beat>]\`.`;
      }

      const where = word.slice(at + 1);

      if (where === "end") {
        points.push({ bar: null, beat: 1, value });
        continue;
      }

      const [barText, beatText, rest] = where.split(".");

      if (rest !== undefined) {
        return `Point \`${word}\` has no valid bar or beat (whole numbers from 1).`;
      }

      const bar = Number(barText);
      const beat = beatText === undefined ? 1 : Number(beatText);

      if (!Number.isInteger(bar) || bar < 1 || !Number.isInteger(beat) || beat < 1) {
        return `Point \`${word}\` has no valid bar or beat (whole numbers from 1).`;
      }

      points.push({ bar, beat, value });
    }

    const ordered = points.every((point, index) => {
      const previous = points[index - 1];

      if (previous === undefined) {
        return true;
      }

      if (previous.bar === null) {
        return false;
      }

      return point.bar === null || point.bar > previous.bar || (point.bar === previous.bar && point.beat >= previous.beat);
    });

    return ordered ? points : "Automation points go in time order.";
  }

  private static position(point: AutomationPointDef): string
  {
    if (point.bar === null) {
      return "end";
    }

    return point.beat === 1 ? `${point.bar}` : `${point.bar}.${ScoreAutomationParser.number(point.beat)}`;
  }

  private static number(value: number): string
  {
    return String(Math.round(value * 1000) / 1000);
  }
}
