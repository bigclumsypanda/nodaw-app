import { TempoMapBuilder } from "@/Application/Audio/Models/TempoMapBuilder";
import { ExpansionEngine } from "@/Domain/Music/Expansion/Models/ExpansionEngine";
import { ScoreAutomationParser } from "@/Domain/Music/Score/Models/ScoreAutomationParser";
import { ScoreFxParser } from "@/Domain/Music/Score/Models/ScoreFxParser";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import type { Score, TrackDef } from "@/Domain/Music/Score/Types/ScoreAst";
import { TakeVocalMapWriter } from "@/Domain/Music/Takes/Models/TakeVocalMapWriter";
import { ScoreClipAddressParser } from "@/Domain/Transactions/Models/ScoreClipAddressParser";

import { READ_SONG_FIELD } from "../../Config/SongToolConfig";
import type { NoDawBoundTool } from "../../Interfaces/NoDawBoundTool";
import { AutoMixSummary } from "../../Models/AutoMixSummary";
import type { MusicToolContext } from "../../Models/MusicToolContext";
import { SongVocalMap } from "../../Models/SongVocalMap";
import { AgentToolValidation } from "../AgentToolValidation";

export class ReadTrackTool
{
  static readonly definition = AgentToolValidation.defineReadTool({
    name: "read_track",
    description:
      "Read one track of the active song (optionally one section, occurrence or variant): its definition, clips with addresses and raw score lines, macros, mix, effect chain and automation lines. An audio track playing a take's vocal also gets `vocalMap`: the voice on the song's bars and sections (intensity tier, level, register as heard). `song` reads it from another song of the project.",
    inputSchema: AgentToolValidation.objectSchema({
      track: { type: "string", description: "Track or layer id, e.g. `lead` or `drums/intense`." },
      section: { type: "string", description: "Limit to one section, e.g. `B`." },
      occurrence: { type: "integer", minimum: 1, description: "Limit to one form occurrence number." },
      variant: { type: "string", description: "Limit to one variant, e.g. `calm`." },
      song: READ_SONG_FIELD,
    }, ["track"]),
    validateFields: (input) => {
      const track = input["track"];

      if (!AgentToolValidation.nonEmptyString(track)) {
        return "track must be a non-empty string";
      }

      const occurrence = input["occurrence"];

      if (occurrence !== undefined && (typeof occurrence !== "number" || !Number.isInteger(occurrence) || occurrence < 1)) {
        return "occurrence must be a positive integer";
      }

      for (const key of ["section", "variant", "song"]) {
        const value = input[key];

        if (value !== undefined && !AgentToolValidation.nonEmptyString(value)) {
          return `${key} must be a non-empty string`;
        }
      }

      return null;
    },
  });

  static bind(context: MusicToolContext): NoDawBoundTool
  {
    return {
      ...ReadTrackTool.definition,
      handle: AgentToolValidation.syncHandler((input) => {
        const validation = ReadTrackTool.definition.validate(input);

        if (!validation.ok) {
          return { ok: false, error: validation.reason };
        }

        const snapshot = context.songs.snapshot(typeof input["song"] === "string" ? input["song"] : null);

        if (!snapshot.ok) {
          return { ok: false, error: snapshot.error };
        }

        const track = String(input["track"]);
        const section = typeof input["section"] === "string" ? input["section"] : null;
        const occurrence = typeof input["occurrence"] === "number" ? input["occurrence"] : null;
        const variant = typeof input["variant"] === "string" ? input["variant"] : null;
        const score = ScoreParser.parse({ text: snapshot.score });
        const definition = score.tracks.find((entry) => entry.name === track) ?? null;
        const layer = score.layers.find((entry) => entry.name === track) ?? null;

        if (definition === null && layer === null) {
          const known = [...score.tracks.map((entry) => entry.name), ...score.layers.map((entry) => entry.name)];

          return { ok: false, error: `Unknown track \`${track}\`; known tracks: ${known.join(", ")}.` };
        }

        const lines = snapshot.score.split("\n");

        const clips = score.clips
          .filter((clip) => clip.track === track)
          .filter((clip) => section === null || clip.section === section)
          .filter((clip) => occurrence === null || clip.occurrence === occurrence)
          .filter((clip) => variant === null || clip.variant === variant)
          .map((clip) => ({
            at: ScoreClipAddressParser.format({ track: clip.track, section: clip.section, occurrence: clip.occurrence, variant: clip.variant }),
            kind: clip.kind,
            ...(clip.refTarget === null ? {} : { ref: clip.refTarget }),
            ...(clip.pattern === null ? {} : { pattern: clip.pattern }),
            ...(Object.keys(clip.params).length === 0 ? {} : { params: clip.params }),
            line: lines[clip.line - 1] ?? "",
          }));

        const macros = score.macros
          .filter((macro) => macro.track === track)
          .map((macro) => ({ name: macro.name, target: macro.target, range: macro.range, curve: macro.curve, default: macro.defaultValue }));

        const mix = score.mix.find((entry) => entry.track === track)?.params ?? null;
        const automation = score.automation.filter((line) => line.track === track).map((line) => ScoreAutomationParser.print(line).slice("auto ".length));
        const fx = score.effects.find((chain) => chain.target === track);
        const effects = fx === undefined ? null : ScoreFxParser.print(fx).slice(`fx ${track} = `.length);
        const automix = snapshot.active ? (context.automix()?.tracks.find((decision) => decision.track === track) ?? null) : null;
        const sound = definition?.sound ?? layer?.sound ?? null;
        const patch = sound !== null && sound.startsWith("patch/") ? score.patches.find((entry) => entry.name === sound.slice("patch/".length)) ?? null : null;
        const vocalMap = definition === null ? null : ReadTrackTool.vocalMap(score, definition, context, section === null ? null : { section, occurrence });

        return {
          ok: true,
          summary: `${snapshot.active ? "" : `song ${snapshot.song.id} (read-only) · `}${track}: ${clips.length} clips${
            section === null ? "" : ` in ${section}${occurrence === null ? "" : `#${occurrence}`}${variant === null ? "" : `/${variant}`}`
          }, ${macros.length} macros, revision ${snapshot.revision}.`,
          data: {
            revision: snapshot.revision,
            track: ReadTrackTool.trackView(definition),
            layer: layer === null ? null : { id: layer.name, of: layer.parent, level: layer.level, sound: layer.sound },
            clips,
            macros,
            mix,
            ...(automation.length === 0 ? {} : { automation }),
            ...(effects === null ? {} : { effects }),
            ...(automix === null ? {} : { automix: AutoMixSummary.track(automix) }),
            ...(patch === null ? {} : { patch: { id: patch.name, recipe: patch.text } }),
            ...(vocalMap === null ? {} : { vocalMap }),
          },
        };
      }),
    };
  }

  private static vocalMap(
    score: Score,
    track: TrackDef,
    context: MusicToolContext,
    only: { readonly section: string; readonly occurrence: number | null } | null,
  ): { readonly note: string; readonly sections: readonly string[]; readonly bars: readonly string[] } | null
  {
    if (track.take === null || context.compiler.takes === null) {
      return null;
    }

    try {
      const performed = ExpansionEngine.expand(score);
      const voice = SongVocalMap.of({ score, performed, framesAt: TempoMapBuilder.build(score, performed).framesAt, track, takes: context.compiler.takes });

      if (voice === null) {
        return null;
      }

      const wanted = (label: string): boolean =>
        only === null || label.split(/[#/]/u)[0] === only.section && (only.occurrence === null || label === (only.occurrence === 1 ? only.section : `${only.section}#${only.occurrence}`));

      const map = {
        ...voice.map,
        sections: voice.map.sections.filter((entry) => wanted(entry.label)),
        bars: voice.map.bars.filter((entry) => wanted(entry.label)),
        gaps: voice.map.gaps.filter((entry) => wanted(entry.label)),
      };

      const view = TakeVocalMapWriter.view(map, voice.barOf);

      return {
        note:
          `The voice of take ${track.take.take} (${track.take.stem}) on this song's bars. Levels are the take's own as recorded (LUFS of its vocal stem against its median sung bar; the take's band: its mix against its median bar), before this song's gain, fades and effects. The tier (low < mid < high < peak, relative to the take) combines the voice's level, how high it sits in the singer's range and the band, and says why. Pitches are as heard after each clip's transposition. A section of this song may play other bars of the take than the card's section of the same name (see "from take bars"): to arrange this song, read these lines, not the card's. The tier says how full a section should be; the register says where to leave room (a louder voice low in its range still wants space around it). Arrange to it: fuller, higher and denser where it rises.`,
        ...view,
      };
    } catch {
      return null;
    }
  }

  private static trackView(definition: TrackDef | null): Readonly<Record<string, string | null>> | null
  {
    if (definition === null) {
      return null;
    }

    return {
      id: definition.name,
      role: definition.role,
      ...(definition.take === null ? {} : { take: definition.take.take, stem: definition.take.stem }),
      sound: definition.sound,
      degrees: definition.degrees,
      articulation: definition.articulation,
      chain: definition.chain,
      amp: definition.amp,
      cab: definition.cab,
    };
  }
}
