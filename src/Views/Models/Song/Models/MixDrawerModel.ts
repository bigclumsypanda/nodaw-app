import { FX_BUS_ID, MIN_AUDIBLE_SEND } from "@/Application/Audio/Config/AudioPlanConfig";
import { AUTOMIX_PROFILES, DEFAULT_AUTOMIX_PROFILE } from "@/Application/Audio/Config/AutoMixConfig";
import { LOUDNESS_GAIN_KIND, MASTER_ROOM_RANGE } from "@/Application/Audio/Config/DefaultMixChainConfig";
import { DEFAULT_REVERB_ROOM, DEFAULT_REVERB_SPACE, DEFAULT_ROOM_BUS_SPACE } from "@/Application/Audio/Config/ReverbSpacesConfig";
import { DEFAULT_STUTTER_RATE, STUTTER_RATES } from "@/Application/Audio/Config/SoundShapingConfig";
import type { AutoMixReport } from "@/Application/Audio/Interfaces/AutoMixReport";
import type { RenderPlan } from "@/Application/Audio/Types/RenderPlan";
import type { ReverbSpace } from "@/Application/Audio/Types/ReverbSpace";
import type { SendPlan } from "@/Application/Audio/Types/SendPlan";
import type { StutterRate } from "@/Application/Audio/Types/StutterRate";
import type { MacroBinding } from "@/Domain/Music/Expansion/Types/PerformedTypes";
import { FxParamTarget } from "@/Domain/Music/Score/Models/FxParamTarget";
import { MacroValueMath } from "@/Domain/Music/Score/Models/MacroValueMath";
import type { MacroDef, MixEntry, Score } from "@/Domain/Music/Score/Types/ScoreAst";
import { NumericClamp } from "@/Shared/Lib/Models/NumericClamp";

import { MIX_DRAWER_AUTOMIX_OFF, MIX_DRAWER_CHARACTER_PARAMS, MIX_DRAWER_CONTROL_LIMIT, MIX_DRAWER_FALLBACK_CONTROLS, MIX_DRAWER_REVERB_SPACES } from "../Config/MixDrawerConfig";
import type { MixControlView } from "../Types/MixControlView";
import type { MixFallbackControl } from "../Types/MixFallbackControl";
import type { MixMasterView } from "../Types/MixMasterView";
import type { MixStripView } from "../Types/MixStripView";

export class MixDrawerModel
{
  static build(score: Score, bindings: readonly MacroBinding[], plan: RenderPlan | null, track: string, automix: AutoMixReport | null = null): MixStripView
  {
    const mix = score.mix.find((entry) => entry.track === track);
    const trackPlan = plan?.tracks.find((candidate) => candidate.id === track) ?? null;
    const sends = trackPlan?.sends ?? [];
    const automated = MixDrawerModel.automated(score, track);
    const rate = mix?.params["stutter.rate"];

    return {
      track,
      levelDb: MixDrawerModel.numberParam(mix, "level") ?? 0,
      pan: MixDrawerModel.numberParam(mix, "pan") ?? 0,
      controls: MixDrawerModel.controls(score, bindings, track, mix, sends),
      character: MIX_DRAWER_CHARACTER_PARAMS.map((param) => ({ param, value: NumericClamp.unit(MixDrawerModel.numberParam(mix, param) ?? 0), automatedIn: automated[param] ?? [] })),
      sends: sends.map((send) => ({ bus: send.bus, gainDb: send.gainDb })),
      inserts: (trackPlan?.inserts ?? []).map((insert) => ({ kind: insert.kind })),
      automation: score.automation.filter((lane) => lane.track === track).map((lane) => ({
        target: lane.target,
        section: lane.occurrence === null ? lane.section : `${lane.section}#${lane.occurrence}`,
        points: lane.points.length,
      })),
      automated,
      stutter: {
        rate: typeof rate === "string" && STUTTER_RATES.has(rate as StutterRate) ? (rate as StutterRate) : DEFAULT_STUTTER_RATE,
        mode: mix?.params["stutter.mode"] === "repeat" ? "repeat" : "gate",
      },
      auto: automix?.tracks.find((decision) => decision.track === track) ?? null,
      effects: score.effects.find((chain) => chain.target === track)?.slots ?? [],
    };
  }

  private static automated(score: Score, track: string): Readonly<Record<string, readonly string[]>>
  {
    const sections: Record<string, string[]> = {};

    for (const lane of score.automation) {
      if (lane.track !== track || FxParamTarget.is(lane.target)) {
        continue;
      }

      const name = lane.occurrence === null ? lane.section : `${lane.section}#${lane.occurrence}`;
      const list = sections[lane.target] ?? [];

      sections[lane.target] = list.includes(name) ? list : [...list, name];
    }

    return sections;
  }

  static master(score: Score, plan: RenderPlan | null): MixMasterView
  {
    const declared = score.master["loudness"];
    const parsed = declared === undefined ? Number.NaN : Number.parseFloat(declared);
    const loudnessDb = Number.isFinite(parsed) ? parsed : (MixDrawerModel.planLoudnessDb(plan) ?? 0);

    return {
      loudnessDb,
      target: score.master["target"] ?? null,
      reverbSpace: MixDrawerModel.reverbSpace(score.master["reverb"], DEFAULT_REVERB_SPACE),
      reverbRoom: MixDrawerModel.reverbRoom(score.master["room"]),
      roomBusSpace: MixDrawerModel.reverbSpace(score.master["room.reverb"], DEFAULT_ROOM_BUS_SPACE),
      roomBusRoom: MixDrawerModel.reverbRoom(score.master["room.room"]),
      roomBusUsed: score.mix.some((entry) => (MixDrawerModel.numberParam(entry, "room") ?? 0) > MIN_AUDIBLE_SEND),
      automix: MixDrawerModel.automix(score.master),
    };
  }

  private static automix(master: Readonly<Record<string, string>>): string
  {
    if (master["automix"] === MIX_DRAWER_AUTOMIX_OFF) {
      return MIX_DRAWER_AUTOMIX_OFF;
    }

    const profile = master["profile"];

    return profile !== undefined && AUTOMIX_PROFILES[profile] !== undefined ? profile : DEFAULT_AUTOMIX_PROFILE;
  }

  private static reverbSpace(declared: string | undefined, fallback: ReverbSpace): ReverbSpace
  {
    return MIX_DRAWER_REVERB_SPACES.find((space) => space === declared) ?? fallback;
  }

  private static reverbRoom(declared: string | undefined): number
  {
    const parsed = declared === undefined ? Number.NaN : Number.parseFloat(declared);

    if (!Number.isFinite(parsed)) {
      return DEFAULT_REVERB_ROOM;
    }

    return NumericClamp.clamp(parsed, MASTER_ROOM_RANGE[0], MASTER_ROOM_RANGE[1]);
  }

  private static planLoudnessDb(plan: RenderPlan | null): number | null
  {
    const insert = plan?.master.inserts.find((candidate) => candidate.kind === LOUDNESS_GAIN_KIND);
    const gain = (insert?.params as { gainDb?: unknown } | undefined)?.gainDb;

    return typeof gain === "number" && Number.isFinite(gain) ? gain : null;
  }

  private static controls(score: Score, bindings: readonly MacroBinding[], track: string, mix: MixEntry | undefined, sends: readonly SendPlan[]): readonly MixControlView[]
  {
    const macros = score.macros.filter((macro) => macro.track === track);
    const activeByName = new Map(bindings.filter((binding) => binding.track === track).map((binding) => [binding.name, binding.active]));
    const controls: MixControlView[] = macros.slice(0, MIX_DRAWER_CONTROL_LIMIT).map((macro) => MixDrawerModel.macroControl(macro, activeByName));

    for (const fallback of MIX_DRAWER_FALLBACK_CONTROLS) {
      if (controls.length >= MIX_DRAWER_CONTROL_LIMIT) {
        break;
      }

      const alreadyBound = controls.some((control) => control.target === fallback.target) || macros.some((macro) => macro.target === fallback.target || macro.name.toLowerCase() === fallback.name);

      if (alreadyBound) {
        continue;
      }

      const value = MixDrawerModel.fallbackValue(fallback.name, mix, sends);

      controls.push({
        kind: "mix",
        key: `mix:${track}.${fallback.name}`,
        name: fallback.name,
        target: fallback.target,
        value01: value,
        display: String(Number(value.toFixed(3))),
        format: (value01: number) => String(Number(value01.toFixed(3))),
        active: true,
      });
    }

    return controls;
  }

  private static macroControl(macro: MacroDef, activeByName: ReadonlyMap<string, boolean>): MixControlView
  {
    return {
      kind: "macro",
      key: `macro:${macro.track}.${macro.name}`,
      name: macro.name,
      target: macro.target,
      value01: MacroValueMath.normalize(macro),
      display: MacroValueMath.display(macro),
      format: (value01: number) => MacroValueMath.denormalize(macro, value01),
      active: activeByName.get(macro.name) ?? true,
    };
  }

  private static fallbackValue(name: MixFallbackControl, mix: MixEntry | undefined, sends: readonly SendPlan[]): number
  {
    const declared = MixDrawerModel.numberParam(mix, name);

    if (declared !== null) {
      return NumericClamp.unit(declared);
    }

    if (name === "space") {
      const send = sends.find((candidate) => candidate.bus === FX_BUS_ID);

      if (send !== undefined) {
        return NumericClamp.unit(Math.pow(10, send.gainDb / 20));
      }
    }

    const fallback = MIX_DRAWER_FALLBACK_CONTROLS.find((control) => control.name === name);

    return fallback?.value ?? 0;
  }

  private static numberParam(entry: MixEntry | undefined, key: string): number | null
  {
    const value = entry?.params[key];

    return typeof value === "number" && Number.isFinite(value) ? value : null;
  }
}
