import { InstalledSoundId } from "@/Application/Content/Models/InstalledSoundId";
import { TAKE_STEMS } from "@/Domain/Music/Score/Config/ScorePatterns";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import type { ScoreCommand } from "@/Domain/Transactions/Types/ScoreCommand";

import { MACRO_NAME_SCHEMA, MACRO_TARGET_SCHEMA } from "../../Config/MacroTargetSchema";
import type { NoDawBoundTool } from "../../Interfaces/NoDawBoundTool";
import { ClipCommands } from "../../Models/ClipCommands";
import { EffectChainSuggestions } from "../../Models/EffectChainSuggestions";
import { MacroCommands } from "../../Models/MacroCommands";
import type { MusicToolContext } from "../../Models/MusicToolContext";
import { PluginArticulationGuard } from "../../Models/PluginArticulationGuard";
import { RoleDefaultSounds } from "../../Models/RoleDefaultSounds";
import { WriteTracksLayerSounds } from "../../Models/WriteTracksLayerSounds";
import { WriteTracksPlugins } from "../../Models/WriteTracksPlugins";
import { WriteTracksTakes } from "../../Models/WriteTracksTakes";
import { AgentToolValidation } from "../AgentToolValidation";
import { ClearableTrackKeys } from "./ClearableTrackKeys";
import { MusicToolInput } from "./MusicToolInput";

export class WriteTracksTool
{
  static readonly definition = AgentToolValidation.defineMutationTool({
    name: "write_tracks",
    description:
      "Create or replace tracks, layers and their clips (generator patterns or explicit notes), and declare their macros. An audio track plays a stem of an audio take, or the audio file itself, in `audio` clips, warped to the song's tempo and key or as it is. One call writes a whole song as one Undo step. An item that cannot apply (a bad clip or control) is left out and listed under notApplied with the reason while the rest applies: fix and resend only those.",
    inputSchema: AgentToolValidation.objectSchema({
      revision: { type: "string", description: "Optional: the score revision you read (get_song); a write against an older one is refused. Omitted: the current score." },
      tracks: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["id"],
          properties: {
            id: { type: "string", description: "Track id, e.g. `lead`." },
            sound: {
              type: "string",
              description:
                "Sound reference from find_sounds (`synth/saw-lead`, `patch/<id>`, a plugin preset `plugin/…` or a library sound `plugin-library/<id>`); a new track defaults to the role preset; an existing track keeps its sound when left out.",
            },
            role: { type: "string", description: "Role: bass, pad, keys, lead, arp, drums, fx." },
            degrees: { type: "string", enum: ["mode", "major"] },
            articulation: { type: "string", description: "Recorded articulation a sampled sound plays by default (find_sounds lists them, e.g. `pizzicato`); empty clears it." },
            chain: { type: "string", description: "Instrument chain (amp/cab or keys finish, e.g. `guitar-crunch`); `none` removes the sound's own chain, empty returns to it." },
            amp: { type: "string", description: "A declared amp capture alias in place of the chain's amp, `none`, or empty for the chain's own; add a new capture with set_sound amp." },
            cab: { type: "string", description: "A declared cabinet IR alias, `none`, or empty for the chain's own; add a new IR with set_sound cab." },
            take: { type: "string", description: "Audio track: the project audio take to play (file id like `f3`, or its name); no sound. Its clips are kind `audio`." },
            stem: { type: "string", enum: [...TAKE_STEMS], description: "A separated stem (default vocals), or `original`: the file itself (any audio of the user's)." },
            layer: {
              type: "object",
              additionalProperties: false,
              required: ["parent", "level"],
              description: "Declare the id as an additive layer of a parent track.",
              properties: {
                parent: { type: "string" },
                level: { type: "integer", minimum: 1 },
                sound: { type: "string" },
                articulation: { type: "string", description: "Recorded articulation the layer's sampled sound plays by default (else its track's); empty returns to the track's." },
              },
            },
            clips: {
              type: "array",
              items: {
                type: "object",
                additionalProperties: false,
                required: ["section"],
                properties: {
                  section: { type: "string" },
                  occurrence: { type: "integer", minimum: 1 },
                  variant: { type: "string" },
                  kind: { type: "string", enum: ["chord", "line", "melody", "arp", "drums", "notes", "abc", "ref", "audio", "scratch"] },
                  ref: { type: "string", description: "Reference target for kind=ref, e.g. `lead@B`." },
                  pattern: { type: "string", description: "Pattern text (see the DSL reference)." },
                  params: {
                    type: "object",
                    description:
                      'Clip parameters, e.g. {style:"strum", "strum.speed":0.6} or {voicing:"spread"}; the rhythm goes in pattern. An audio clip: {from, bars} (the take\'s bars as its card numbers them; a clip longer than its section plays on over the next sections, so from:1 with all the take\'s bars on the first section plays the whole take), optional at (bar of the section) and beat (beat of that bar), gain (dB), semitones (else the song\'s key), warp ("off" keeps its speed), formants (keep|shift), fade (ms, both ends; fadein/fadeout for one end), reverse ("on" plays it backwards on the same beats), mute ("on" keeps the clip silent), separation (auto|clean|fast; keep auto). A file played as it is (stem original, not analyzed or not to be warped): {warp:"off"} with optional offset (seconds into the file) and bars (song bars; else to its end). A scratch clip (pattern of gestures baby, forward, chirp, transformer, flare, scribble, tear, backspin, tapestop, rewind, spinup, play; . rests, - holds): {sample} a sound id (a one-shot plays its file, any other sound is played into a record with notes "c4+eb4+g4"; else the track\'s own sound), take:<take> with stem, or asset:<generated sample>; from (seconds, or "4b" beats) the cue point; speed 0.25..4 (hand), depth 0..1 (stroke length), gain dB.',
                  },
                },
              },
            },
            macros: {
              type: "array",
              description: "User-facing controls; declare them by default on every track.",
              items: {
                type: "object",
                additionalProperties: false,
                required: ["name", "target"],
                properties: {
                  name: MACRO_NAME_SCHEMA,
                  target: MACRO_TARGET_SCHEMA,
                  range: { type: "string", description: "e.g. 0.2..0.9." },
                  curve: { type: "string", enum: ["lin", "exp", "log"] },
                  default: { type: "string", description: "Default value inside the range." },
                },
              },
            },
          },
        },
      },
    }, ["tracks"]),
    validateFields: (input) => {
      const revision = MusicToolInput.string(input, "revision", "revision", { required: true, max: 128 });
      const tracks = MusicToolInput.array(input["tracks"], "tracks", 64);

      if (revision !== null) {
        return revision;
      }

      if (tracks !== null) {
        return tracks;
      }

      for (const [index, entry] of (input["tracks"] as unknown[]).entries()) {
        const item = `tracks[${index}]`;
        const recordProblem = MusicToolInput.record(entry, item);

        if (recordProblem !== null) {
          return recordProblem;
        }

        const track = entry as Record<string, unknown>;

        const problem = MusicToolInput.string(track, "id", `${item}.id`, { required: true, max: 64 })
          ?? MusicToolInput.string(track, "sound", `${item}.sound`, { max: 128 })
          ?? MusicToolInput.string(track, "role", `${item}.role`, { max: 64 })
          ?? MusicToolInput.oneOf(track, "degrees", `${item}.degrees`, ["mode", "major"])
          ?? ClearableTrackKeys.problem(track, item)
          ?? MusicToolInput.string(track, "take", `${item}.take`, { max: 128 })
          ?? MusicToolInput.oneOf(track, "stem", `${item}.stem`, TAKE_STEMS);

        if (problem !== null) {
          return problem;
        }

        if (track["layer"] !== undefined) {
          const layerRecord = MusicToolInput.record(track["layer"], `${item}.layer`);

          if (layerRecord !== null) {
            return layerRecord;
          }

          const layer = track["layer"] as Record<string, unknown>;

          const layerProblem = MusicToolInput.string(layer, "parent", `${item}.layer.parent`, { required: true, max: 64 })
            ?? MusicToolInput.number(layer, "level", `${item}.layer.level`, { integer: true, min: 1, max: 8 })
            ?? MusicToolInput.string(layer, "sound", `${item}.layer.sound`, { max: 128 })
            ?? MusicToolInput.string(layer, "articulation", `${item}.layer.articulation`, { max: 32 });

          if (layerProblem !== null) {
            return layerProblem;
          }
        }

        const clips = MusicToolInput.clips(track, `${item}.clips`);

        if (clips !== null) {
          return clips;
        }

        const macros = MusicToolInput.macros(track, `${item}.macros`);

        if (macros !== null) {
          return macros;
        }
      }

      return null;
    },
  });

  static bind(context: MusicToolContext): NoDawBoundTool
  {
    return {
      ...WriteTracksTool.definition,
      handle: async (input) => {
        const validation = WriteTracksTool.definition.validate(input);

        if (!validation.ok) {
          return { ok: false, error: validation.reason };
        }

        const snapshot = context.snapshot();

        if (!snapshot.ok) {
          return { ok: false, error: snapshot.error };
        }

        const score = ScoreParser.parse({ text: snapshot.score });
        const commands: ScoreCommand[] = [];
        const defaults = new RoleDefaultSounds(context.contentLibrary());
        const entries = input["tracks"] as Array<Record<string, unknown>>;
        const plugins = await WriteTracksPlugins.capture(context, score, entries);

        if (plugins !== null && "error" in plugins) {
          return { ok: false, error: plugins.error };
        }

        commands.push(...WriteTracksPlugins.creations(score, entries, plugins, context.contentLibrary()));

        const takes = WriteTracksTakes.commands(score, context.project(), entries);

        commands.push(...takes.commands);

        const layerNotes: string[] = [];

        for (const entry of entries.filter((candidate) => !takes.rejected.has(String(candidate["id"])))) {
          const id = String(entry["id"]);
          const layer = entry["layer"] as Record<string, unknown> | undefined;
          const existing = score.tracks.some((track) => track.name === id) || score.layers.some((item) => item.name === id);
          const requestedSound = typeof entry["sound"] === "string" ? entry["sound"] : null;

          const requestedInstrument = requestedSound === null ? null : InstalledSoundId.instrumentId(requestedSound);

          if (requestedInstrument !== null && context.contentLibrary().instrument(requestedInstrument) === null) {
            return { ok: false, error: `Sampled sound \`${requestedSound}\` is not installed; call find_sounds. Nothing was applied.` };
          }

          const audio = takes.tracks.get(id);

          if (audio !== undefined) {
            commands.push(audio);
          } else if (layer !== undefined) {
            commands.push(WriteTracksLayerSounds.command(entries, id, layer, layerNotes));
          } else {
            if (!existing && typeof entry["role"] !== "string") {
              return { ok: false, error: `tracks: new track \`${id}\` needs a role (bass, pad, keys, lead, arp, drums, fx).` };
            }

            let sound = typeof entry["sound"] === "string" ? entry["sound"] : null;

            if (plugins?.handled.has(id) === true) {
              sound = null;
            } else if (sound === null && !existing) {
              sound = defaults.pick(id, entry["role"]);
            }

            commands.push({
              kind: "setTrack",
              track: id,
              ...(sound === null ? {} : { sound }),
              ...(typeof entry["role"] === "string" ? { role: entry["role"] } : {}),
              ...(entry["degrees"] === "major" ? { degrees: "major" } : {}),
              ...ClearableTrackKeys.values(entry),
            });
          }

          commands.push(...ClipCommands.of(id, entry));
          commands.push(...MacroCommands.of(id, entry));
        }

        const guarded = PluginArticulationGuard.filter(score, context.project()?.pluginSounds ?? [], commands);

        const options = {
          keepValid: true,
          unchangedHint: "the tracks already exist as requested; add clips, params or macros to change them",
          details: { ...defaults.details(), ...EffectChainSuggestions.details(score, entries) },
          rejected: [...takes.rejected.values(), ...guarded.rejected, ...layerNotes],
        };

        return WriteTracksPlugins.apply(context, String(input["revision"]), guarded.commands, plugins, options);
      },
    };
  }
}
