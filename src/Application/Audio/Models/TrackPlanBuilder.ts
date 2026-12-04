import type { AutoMixTrackContext } from "@/Application/Audio/Interfaces/AutoMixTrackContext";
import type { SoundMacroTable } from "@/Application/Audio/Interfaces/SoundMacroTable";
import type { TrackChainOptions } from "@/Application/Audio/Interfaces/TrackChainOptions";
import type { TrackPlanSources } from "@/Application/Audio/Interfaces/TrackPlanSources";
import type { InstrumentPlan } from "@/Application/Audio/Types/InstrumentPlan";
import type { SendPlan } from "@/Application/Audio/Types/SendPlan";
import type { TrackPlan } from "@/Application/Audio/Types/TrackPlan";
import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";
import { DRUM_ROLES, DRUMS_BUS_ID, FX_BUS_ID, FX_SEND_GAIN_DB, MAX_PLAN_GAIN_DB, MUSIC_BUS_ID, roleGainDb, roleStagingOffsetDb, SEND_ROLES, sendGainDbFromSpace } from "../Config/AudioPlanConfig";
import { DUCK_ROLES, echoCompensationDb, textureCompensationDb, widthCompensationDb } from "../Config/DefaultMixChainConfig";
import { NO_TRACK_GEAR } from "../Config/GearConfig";
import { SoundPresetCatalog } from "../Config/SoundPresets";
import type { RenderPlanWarning } from "../Interfaces/RenderPlanWarning";
import { AudioTrackResolver } from "./AudioTrackResolver";
import { AutoMixRoles } from "./AutoMixRoles";
import { DefaultMixChain } from "./DefaultMixChain";
import { FxChainCompiler } from "./FxChainCompiler";
import { FxMacroValues } from "./FxMacroValues";
import { GearChainResolver } from "./GearChainResolver";
import { KitSamplesBinding } from "./KitSamplesBinding";
import { LayerIntensity } from "./LayerIntensity";
import { MixMacroValues } from "./MixMacroValues";
import { PackGainSplit } from "./PackGainSplit";
import { PluginTrackResolver } from "./PluginTrackResolver";
import { ScratchTrackResolver } from "./ScratchTrackResolver";
import { SoundMacroMapper } from "./SoundMacroMapper";
import { resolveSoundRecipe } from "./SoundRecipeReference";
import { SoundShapingResolver } from "./SoundShapingResolver";
import { TrackInstrumentChain } from "./TrackInstrumentChain";
import { TrackMixParams } from "./TrackMixParams";
import { TrackPatchCompiler } from "./TrackPatchCompiler";
import { TrackPluginInputs } from "./TrackPluginInputs";
import { UserLibraryTrackResolver } from "./UserLibraryTrackResolver";

export class TrackPlanBuilder
{
  static build(score: Score, intensity: number, warnings: RenderPlanWarning[], sources: TrackPlanSources, contexts: Map<string, AutoMixTrackContext> = new Map()): TrackPlan[]
  {
    const tracks: TrackPlan[] = [];

    for (const track of score.tracks) {
      const audio = track.take === null ? ScratchTrackResolver.resolve({ score, track, sources, warnings }) : AudioTrackResolver.of({ score, track, sources, warnings });

      const built = TrackPlanBuilder.trackPlan(score, { id: track.name, role: track.role, sound: track.sound, chain: track.chain, gear: track, audio }, warnings, sources);

      tracks.push(built.plan);
      contexts.set(track.name, { ...built.context, parent: null });
    }

    for (const layer of score.layers) {
      const parent = score.tracks.find((candidate) => candidate.name === layer.parent);
      const sound = layer.sound ?? parent?.sound ?? null;
      const built = TrackPlanBuilder.trackPlan(score, { id: layer.name, role: parent?.role ?? "", sound, chain: parent?.chain ?? null, gear: parent ?? NO_TRACK_GEAR, audio: null }, warnings, sources);

      tracks.push(built.plan);
      contexts.set(layer.name, { ...built.context, parent: layer.parent });
    }

    LayerIntensity.apply({ score, intensity, tracks, contexts });

    return tracks;
  }

  private static trackPlan(
    score: Score,
    { id, role, sound, chain: requestedChain, gear, audio }: {
      readonly id: string;
      readonly role: string;
      readonly sound: string | null;
      readonly chain: string | null;
      readonly gear: { readonly amp: string | null; readonly cab: string | null };
      readonly audio: InstrumentPlan | null;
    },
    warnings: RenderPlanWarning[],
    sources: TrackPlanSources,
  ): { plan: TrackPlan; context: Omit<AutoMixTrackContext, "parent"> }
  {
    const { content, sounds, packRefs, duckSource } = sources;
    const frozen = audio === null ? UserLibraryTrackResolver.resolve(score, id, sound, sources, warnings) : null;
    const plugin = audio ?? frozen ?? (sound?.startsWith("plugin/") === true ? PluginTrackResolver.resolve(TrackPluginInputs.of(score, id, sound, warnings, sources)).instrument : null);
    const pluginTrack = audio !== null || frozen !== null || sound?.startsWith("plugin/") === true;
    const patch = pluginTrack ? null : resolveSoundRecipe(sound, score, sounds);
    const resolution = SoundPresetCatalog.resolveWithContent(pluginTrack ? null : sound, role, content);

    if (resolution.dependency !== null && plugin === null) {
      packRefs.set(resolution.dependency.id, { id: resolution.dependency.id, version: resolution.dependency.version, hash: resolution.dependency.hash });
    }

    const resolvedPreset = resolution.preset;
    const substitution = resolution.substitution;

    if (substitution !== null && patch === null && !pluginTrack) {
      const { requested, resolved, reason } = substitution;

      warnings.push({
        kind: "soundSubstitution",
        track: id,
        requested,
        resolved,
        reason,
        message: `track \`${id}\`: sound \`${requested}\` is not available (${reason}); using \`${resolved}\`.`,
      });
    }

    const preset = patch === null && plugin === null ? resolvedPreset : null;
    let instrument = plugin ?? structuredClone(resolvedPreset.instrument);
    let patchMacros: SoundMacroTable | null = null;

    const kit = patch === null && plugin === null && instrument.kind === "kit";

    if (patch === null && plugin === null && resolution.path !== null && typeof instrument.params === "object" && instrument.params !== null) {
      instrument.params = kit ? KitSamplesBinding.bind(instrument, resolution.path) : { ...(instrument.params as Record<string, unknown>), path: resolution.path };
    }

    if (patch !== null) {
      const compiled = TrackPatchCompiler.compile({ patch, track: id, sound, fallback: resolution.preset.id, content, samples: sources.samples, packRefs, warnings });

      if (compiled !== null) {
        instrument = compiled.instrument;
        patchMacros = compiled.macros;
      }
    }

    const macros = score.macros.filter((macro) => macro.track === id);
    const mix = MixMacroValues.apply(id, score.mix.find((entry) => entry.track === id), macros);
    const macroSource = patchMacros ?? preset;

    if (plugin === null) {
      SoundMacroMapper.apply(instrument, macroSource, macros);
    }

    const brightness = TrackMixParams.number(mix, "brightness");
    let brightnessTone: number | null = null;

    if (brightness !== null && (plugin !== null || !SoundMacroMapper.applyBrightness(instrument, brightness))) {
      brightnessTone = brightness;
    }

    const space = TrackMixParams.number(mix, "space");
    const macroSpace = SoundMacroMapper.resolveTarget(macroSource, macros, "sound.space");
    let sends: SendPlan[] = [];

    if (macroSpace !== null) {
      sends = [{ bus: FX_BUS_ID, gainDb: sendGainDbFromSpace(macroSpace) }];
    } else if (space !== null) {
      sends = [{ bus: FX_BUS_ID, gainDb: sendGainDbFromSpace(space) }];
    } else if (SEND_ROLES.has(role)) {
      sends = [{ bus: FX_BUS_ID, gainDb: FX_SEND_GAIN_DB }];
    }

    const room = TrackMixParams.unit(mix, "room");

    sends = SoundShapingResolver.sends(score, id, sends, room);

    const staging = roleStagingOffsetDb(role);
    const level = TrackMixParams.number(mix, "level") ?? 0;
    let trackGainDb = roleGainDb(role) + level;
    let offsetDb = level;

    if (staging !== 0) {
      const applied = Math.min(staging, MAX_PLAN_GAIN_DB - instrument.gainDb);

      instrument.gainDb += applied;
      trackGainDb += staging - applied;
    }

    const width = TrackMixParams.unit(mix, "width");

    if (width !== null) {
      trackGainDb += widthCompensationDb(width);
      offsetDb += widthCompensationDb(width);
    }

    const echo = TrackMixParams.unit(mix, "echo");

    if (echo !== null) {
      trackGainDb += echoCompensationDb(echo);
      offsetDb += echoCompensationDb(echo);
    }

    const texture = TrackMixParams.unit(mix, "texture");

    if (texture !== null) {
      trackGainDb += textureCompensationDb(texture);
      offsetDb += textureCompensationDb(texture);
    }

    const duck = TrackMixParams.unit(mix, "duck");

    const ownChain = TrackInstrumentChain.of(score, { track: id, requested: requestedChain, preset, macros, warnings, tempo: score.header.tempo }, sources);
    const instrumentChain = GearChainResolver.apply({ score, track: id, amp: gear.amp, cab: gear.cab, chain: ownChain, macros, registered: sources.samples, warnings });

    trackGainDb += instrumentChain.makeupDb;

    const fx = FxChainCompiler.compile(FxMacroValues.apply(score.effects.find((chain) => chain.target === id), macros), {
      track: id,
      tempo: score.header.tempo,
      warnings,
      plugin: (sound, slot) => PluginTrackResolver.fxSlot(TrackPluginInputs.of(score, id, sound, warnings, sources), slot),
      ...FxChainCompiler.timeline(sources),
    });

    const chain: TrackChainOptions = {
      drive: TrackMixParams.unit(mix, "drive"),
      width,
      punch: TrackMixParams.unit(mix, "punch"),
      duck: DUCK_ROLES.has(role) && id !== duckSource ? (duck ?? 1) : null,
      duckSource,
      brightnessTone,
      echo,
      texture,
      tempo: score.header.tempo,
      shaping: SoundShapingResolver.options(score, id, mix),
      ownCompressor: fx.compressor,
      ownLowCut: fx.lowCut,
    };

    const plan: TrackPlan = {
      id,
      instrument,
      gainDb: PackGainSplit.apply(instrument, trackGainDb, kit || plugin !== null ? 0 : resolution.gainDb),
      pan: TrackMixParams.clampPan(TrackMixParams.number(mix, "pan") ?? 0),
      mute: false,
      solo: false,
      bus: DRUM_ROLES.has(role) ? DRUMS_BUS_ID : MUSIC_BUS_ID,
      sends,
      inserts: [...instrumentChain.inserts, ...fx.inserts, ...DefaultMixChain.trackInserts(role, chain)],
    };

    const context = {
      role,
      mixRole: AutoMixRoles.of(role, instrumentChain.inserts),
      instrumentInserts: instrumentChain.inserts.length + fx.inserts.length,
      fxInserts: fx.inserts.length,
      fxSlots: new Map([...fx.slots].map(([slot, insert]) => [slot, instrumentChain.inserts.length + insert])),
      soundMacros: plugin === null ? macroSource : null,
      offsetDb,
      explicitPan: TrackMixParams.number(mix, "pan") !== null,
      autoOff: mix?.params["auto"] === "off",
      optedOut: TrackMixParams.optedOut(mix, fx),
    };

    return { plan, context };
  }
}
