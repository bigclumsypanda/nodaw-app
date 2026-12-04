import type { InsertPlan } from "@/Application/Audio/Types/InsertPlan";

import { INSTRUMENT_CHAIN_IDS, INSTRUMENT_CHAINS, NO_INSTRUMENT_CHAIN } from "../Config/InstrumentChainsConfig";
import type { InstrumentChainId } from "../Config/InstrumentChainsConfig";
import type { InstrumentChainMacro } from "../Interfaces/InstrumentChainMacro";
import type { InstrumentChainRequest } from "../Interfaces/InstrumentChainRequest";
import type { InstrumentChainSpec } from "../Interfaces/InstrumentChainSpec";
import type { RenderPlanWarning } from "../Interfaces/RenderPlanWarning";
import type { SoundMacroBinding } from "../Interfaces/SoundMacroBinding";
import { SoundMacroMapper } from "./SoundMacroMapper";

export class InstrumentChainBuilder
{
  static readonly MACRO_TARGETS: Readonly<Record<InstrumentChainMacro, string>> = {
    drive: "sound.drive",
    tone: "sound.tone",
    motion: "sound.motion",
  };

  static isChain(id: string): id is InstrumentChainId
  {
    return (INSTRUMENT_CHAIN_IDS as readonly string[]).includes(id);
  }

  static resolve(trackChain: string | null, soundChain: string | null): InstrumentChainId | null | undefined
  {
    const requested = trackChain ?? soundChain;

    if (requested === null || requested === NO_INSTRUMENT_CHAIN) {
      return null;
    }

    return InstrumentChainBuilder.isChain(requested) ? requested : undefined;
  }

  static spec(id: InstrumentChainId): InstrumentChainSpec
  {
    return INSTRUMENT_CHAINS[id];
  }

  static macroBindings(id: InstrumentChainId): Readonly<Record<string, SoundMacroBinding>>
  {
    const bindings: Record<string, SoundMacroBinding> = {};

    for (const [macro, value] of Object.entries(INSTRUMENT_CHAINS[id].macros) as Array<[InstrumentChainMacro, number]>) {
      bindings[macro] = { target: InstrumentChainBuilder.MACRO_TARGETS[macro], min: 0, max: 1, curve: "linear", default: value };
    }

    return bindings;
  }

  static inserts(id: InstrumentChainId, values: Readonly<Partial<Record<InstrumentChainMacro, number>>>, tempo: number): InsertPlan[]
  {
    const spec = INSTRUMENT_CHAINS[id];

    return spec.stages.map((stage) => {
      const params = structuredClone(stage.params) as Record<string, unknown>;

      for (const binding of stage.bindings ?? []) {
        const value = values[binding.macro] ?? spec.macros[binding.macro] ?? 0.5;
        const [low, high] = binding.range;

        InstrumentChainBuilder.writePath(params, binding.param, low + (high - low) * Math.max(0, Math.min(1, value)));
      }

      if (stage.tempoSynced === true) {
        params["bpm"] = tempo;
      }

      return { kind: stage.kind, params };
    });
  }

  static forTrack(request: InstrumentChainRequest): { inserts: InsertPlan[]; makeupDb: number }
  {
    const chainId = InstrumentChainBuilder.resolve(request.requested, request.preset?.chain ?? null);

    if (chainId === undefined) {
      request.warnings.push(InstrumentChainBuilder.unknownChainWarning(request));

      return { inserts: [], makeupDb: 0 };
    }

    if (chainId === null) {
      return { inserts: [], makeupDb: 0 };
    }

    const bindings = InstrumentChainBuilder.macroBindings(chainId);
    const values: Partial<Record<InstrumentChainMacro, number>> = {};

    for (const [macro, target] of Object.entries(InstrumentChainBuilder.MACRO_TARGETS) as Array<[InstrumentChainMacro, string]>) {
      const binding = bindings[macro];
      const aimed = request.macros.find((candidate) => candidate.target === target);

      if (binding === undefined || aimed === undefined) {
        continue;
      }

      const value = SoundMacroMapper.resolveTarget({ macros: { [aimed.name]: binding } }, [aimed], target);

      if (value !== null) {
        values[macro] = value;
      }
    }

    const ownChain = chainId === request.preset?.chain && request.preset.chainGainDb !== undefined;
    const makeupDb = ownChain ? (request.preset?.chainGainDb ?? 0) : INSTRUMENT_CHAINS[chainId].makeupDb;

    return { inserts: InstrumentChainBuilder.inserts(chainId, values, request.tempo), makeupDb };
  }

  private static unknownChainWarning(request: InstrumentChainRequest): RenderPlanWarning
  {
    const requested = request.requested ?? request.preset?.chain ?? "";
    const known = INSTRUMENT_CHAIN_IDS.map((name) => `\`${name}\``).join(", ");

    return {
      kind: "chain",
      track: request.track,
      requested,
      resolved: "",
      reason: "unknown-chain",
      message: `track \`${request.track}\`: instrument chain \`${requested}\` does not exist (use ${known} or \`none\`); playing without one.`,
    };
  }

  private static writePath(params: Record<string, unknown>, path: string, value: number): void
  {
    const keys = path.split(".");
    const last = keys.pop() ?? "";
    let target = params;

    for (const key of keys) {
      const next = target[key];

      if (typeof next !== "object" || next === null) {
        return;
      }

      target = next as Record<string, unknown>;
    }

    target[last] = Math.round(value * 1000) / 1000;
  }
}
