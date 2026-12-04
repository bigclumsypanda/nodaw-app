import { SCORE_PLUGIN_ID_PATTERN } from "../../Score/Config/ScorePatterns";
import type { PrintScoreInput } from "../../Score/Interfaces/PrintScoreInput";
import { ScoreAutomationParser } from "../../Score/Models/ScoreAutomationParser";
import { ScoreFxParser } from "../../Score/Models/ScoreFxParser";
import type { ClipLine, SongHeader } from "../../Score/Types/ScoreAst";

export class ScorePrinter
{
  static headerFields(h: SongHeader): string
  {
    const feel = `${h.feel === null ? "" : ` feel=${h.feel}`}${h.feelAmount === null ? "" : ` feel.amount=${h.feelAmount}`}`;

    return `tempo=${h.tempo} key=${h.keyTonic}:${h.keyMode} meter=${h.meterNum}/${h.meterDen} swing=${h.swing} seed=${h.seed} gen=${h.gen}${feel}`;
  }

  static print(input: PrintScoreInput): string
  {
    const score = input.score;
    const out: string[] = [];

    out.push(`song ${ScorePrinter.headerFields(score.header)}`);

    if (score.form.length > 0) {
      const entries = score.form.map((e) => `${e.section}${e.variant === null ? "" : `/${e.variant}`}:${e.bars}`);
      out.push(`form ${entries.join(" ")}`);
    }

    for (const chords of score.chords) {
      const addr = `${chords.section}${chords.variant === null ? "" : `/${chords.variant}`}`;
      out.push(`chords ${addr}: ${chords.symbols.join(" | ")}`);
    }

    for (const section of score.sections) {
      const key = section.keyTonic === null ? "" : ` key=${section.keyTonic}:${section.keyMode ?? "ionian"}`;
      const tempo = section.tempo === null ? "" : ` tempo=${section.tempo}`;
      const meter = section.meterNum === null ? "" : ` meter=${section.meterNum}/${section.meterDen ?? 4}`;
      out.push(`section ${section.name}${key}${tempo}${meter}`);
    }

    for (const plugin of score.plugins) {
      out.push(`plugin ${plugin.slug} = ${SCORE_PLUGIN_ID_PATTERN.test(plugin.id) ? plugin.id : `"${plugin.id}"`}`);
    }

    for (const gear of score.gear) {
      out.push(`${gear.kind} ${gear.alias} = ${gear.asset}`);
    }

    for (const take of score.takes) {
      out.push(`take ${take.name} = ${take.file}${take.label === null ? "" : ` "${take.label}"`}`);
    }

    for (const track of score.tracks) {
      const gear = `${track.amp === null ? "" : ` amp=${track.amp}`}${track.cab === null ? "" : ` cab=${track.cab}`}`;

      if (track.take !== null) {
        out.push(`track ${track.name} take=${track.take.take} stem=${track.take.stem} role=${track.role}${gear}`);
        continue;
      }

      const degrees = track.degrees === "mode" ? "" : " degrees=major";
      const articulation = track.articulation === null ? "" : ` articulation=${track.articulation}`;
      const chain = track.chain === null ? "" : ` chain=${track.chain}`;

      const sound = track.sound === "" ? "" : ` sound=${track.sound}`;

      out.push(`track ${track.name}${sound} role=${track.role}${degrees}${articulation}${chain}${gear}`);
    }

    for (const layer of score.layers) {
      const sound = layer.sound === null ? "" : ` sound=${layer.sound}`;
      const articulation = layer.articulation === null ? "" : ` articulation=${layer.articulation}`;
      out.push(`layer ${layer.name} of ${layer.parent} level=${layer.level}${sound}${articulation}`);
    }

    for (const patch of score.patches) {
      out.push(`patch ${patch.name} = ${patch.text}`);
    }

    for (const reference of score.references) {
      const asset = reference.asset === null ? "" : ` asset=${reference.asset}`;

      out.push(`reference ${reference.name}${asset} lufs=${reference.lufs} lra=${reference.lra} crest=${reference.crestDb} width=${reference.width} bands=${reference.bandsDb.join(",")}`);
    }

    for (const clip of score.clips) {
      out.push(ScorePrinter.printClip(clip));
    }

    for (const macro of score.macros) {
      const range = macro.range === null ? "" : ` range=${macro.range}`;
      const curve = macro.curve === null ? "" : ` curve=${macro.curve}`;
      const def = macro.defaultValue === null ? "" : ` default=${macro.defaultValue}`;
      out.push(`macro ${macro.track}.${macro.name} = ${macro.target}${range}${curve}${def}`);
    }

    if (score.mix.length > 0) {
      const groups = score.mix.map((entry) => {
        const params = Object.entries(entry.params).map(([k, v]) => `${k}=${v}`).join(" ");

        return params === "" ? entry.track : `${entry.track} ${params}`;
      });

      out.push(`mix ${groups.join(" ; ")}`);
    }

    for (const chain of score.effects) {
      out.push(ScoreFxParser.print(chain));
    }

    for (const lane of score.automation) {
      out.push(ScoreAutomationParser.print(lane));
    }

    const masterKeys = Object.keys(score.master);

    if (masterKeys.length > 0) {
      const params = masterKeys.map((k) => `${k}=${score.master[k]}`).join(" ");
      out.push(`master ${params}`);
    }

    return `${out.join("\n")}\n`;
  }

  private static printClip(clip: ClipLine): string
  {
    const addr = `${clip.section}${clip.occurrence === null ? "" : `#${clip.occurrence}`}${clip.variant === null ? "" : `/${clip.variant}`}`;
    const head = clip.kind === "ref" ? `@${clip.refTarget ?? ""}` : clip.kind;
    const params = Object.entries(clip.params).map(([k, v]) => ScorePrinter.printParam(k, v)).join(" ");
    const tail = `${params === "" ? "" : ` ${params}`}${clip.pattern === null ? "" : ` ${ScorePrinter.printPattern(clip.pattern)}`}`;

    return `${clip.track} ${addr} ${head}${tail}`;
  }

  private static printPattern(pattern: string): string
  {
    if (pattern === "" || /\s|\|/.test(pattern)) {
      return `"${pattern}"`;
    }

    return pattern;
  }

  private static printParam(key: string, value: string | number | boolean): string
  {
    if (key === "performed" && value === true) {
      return "performed";
    }

    return `${key}=${ScorePrinter.printParamValue(value)}`;
  }

  private static printParamValue(value: string | number | boolean): string
  {
    if (typeof value === "string" && (value.includes(" ") || value.includes("|"))) {
      return `"${value}"`;
    }

    return String(value);
  }
}
