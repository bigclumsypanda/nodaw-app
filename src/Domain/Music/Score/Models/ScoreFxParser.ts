import { FX_AIRWINDOWS, FX_CHAIN_BUSES, FX_EQ_DEFAULT_Q, FX_KINDS, FX_LIMITS, FX_LINE_HINT } from "../../Score/Config/FxKinds";
import type { FxKind } from "../../Score/Config/FxKinds";
import { ScoreLineReader } from "../../Score/Models/ScoreLineReader";
import type { FxChainDef, FxEqBandDef, FxSlotDef, LayerDef, ScoreDiagnostic, TrackDef } from "../../Score/Types/ScoreAst";
import { FxChainTarget } from "./FxChainTarget";
import { FxNumberFormat } from "./FxNumberFormat";
import { FxSlotParser } from "./FxSlotParser";

export class ScoreFxParser
{
  static claims(stripped: string): boolean
  {
    return /^fx\s+\S+\s*=/u.test(stripped);
  }

  static parse(stripped: string, line: number, chains: FxChainDef[], diagnostics: ScoreDiagnostic[]): void
  {
    const fail = (message: string): void => {
      diagnostics.push(ScoreLineReader.fail(line, 1, "syntax", message, FX_LINE_HINT));
    };

    const match = /^fx\s+(\S+)\s*=\s*(.*)$/u.exec(stripped);
    const target = match?.[1] ?? "";

    if (match === null || FxChainTarget.of(target) === null) {
      fail(`An effect chain line is \`fx <track> = <effect> | <effect> …\` (or \`fx bus:<${FX_CHAIN_BUSES.join("|")}> = …\`, \`fx master = …\`).`);

      return;
    }

    if (chains.some((chain) => chain.target === target)) {
      fail(`\`${target}\` already has an effect chain; write its effects on one line.`);

      return;
    }

    if (chains.length >= FX_LIMITS.maxChains) {
      fail(`At most ${FX_LIMITS.maxChains} effect chains per song.`);

      return;
    }

    const parts = (match[2] ?? "").split("|").map((part) => part.trim());

    if (parts.length > FX_LIMITS.maxSlots || parts.some((part) => part === "")) {
      fail(parts.length > FX_LIMITS.maxSlots ? `At most ${FX_LIMITS.maxSlots} effects per chain.` : "Every effect between `|` needs a kind.");

      return;
    }

    const slots: FxSlotDef[] = [];

    for (const part of parts) {
      const slot = FxSlotParser.parse(part);

      if (typeof slot === "string") {
        fail(slot);

        return;
      }

      slots.push(slot);
    }

    const names = slots.map((slot) => slot.name).filter((name) => name !== null);

    if (new Set(names).size !== names.length) {
      fail("Slot names (`comp@glue`) are unique within a chain.");

      return;
    }

    chains.push({ target, slots, line });
  }

  static check(chains: readonly FxChainDef[], tracks: readonly TrackDef[], layers: readonly LayerDef[], diagnostics: ScoreDiagnostic[]): void
  {
    const ids = new Set([...tracks.map((track) => track.name), ...layers.map((layer) => layer.name)]);

    for (const chain of chains) {
      if (FxChainTarget.isMix(chain.target)) {
        ScoreFxParser.checkMix(chain, diagnostics);
        continue;
      }

      if (!ids.has(chain.target)) {
        diagnostics.push(ScoreLineReader.fail(chain.line, 1, "unknown-track", `Effect chain for unknown track \`${chain.target}\`.`, "Name a declared track or layer."));
      }

      for (const slot of chain.slots) {
        const source = slot.words["sc"];

        if (source === chain.target) {
          diagnostics.push(
            ScoreLineReader.fail(chain.line, 1, "syntax", `Track \`${chain.target}\` cannot key its compressor from itself.`, "Leave `sc=` out to compress from the track's own signal."),
          );
        } else if (source !== undefined && !ids.has(source)) {
          diagnostics.push(ScoreLineReader.fail(chain.line, 1, "unknown-track", `Compressor sidechain \`sc=${source}\` names no track.`, "Key it from a declared track (`sc=kick`)."));
        }
      }
    }
  }

  private static checkMix(chain: FxChainDef, diagnostics: ScoreDiagnostic[]): void
  {
    for (const slot of chain.slots) {
      if (slot.words["sc"] !== undefined) {
        diagnostics.push(ScoreLineReader.fail(chain.line, 1, "syntax", `A compressor on \`${chain.target}\` takes no sidechain.`, "Key a track's compressor instead (`sc=kick`)."));
      }
    }
  }

  static print(chain: Omit<FxChainDef, "line">): string
  {
    return `fx ${chain.target} = ${chain.slots.map((slot) => ScoreFxParser.printSlot(slot)).join(" | ")}`;
  }

  static printSlot(slot: FxSlotDef): string
  {
    const parts = [slot.name === null ? slot.kind : `${slot.kind}@${slot.name}`];

    if (slot.bypass) {
      parts.push("off");
    }

    if (slot.arg !== null) {
      parts.push(slot.arg);
    }

    parts.push(...slot.bands.map((band) => ScoreFxParser.printBand(band)), ...slot.flags);

    for (const name of ScoreFxParser.paramOrder(slot)) {
      const value = slot.params[name];

      if (value !== undefined) {
        parts.push(`${name}=${name === "hp" || name === "lp" ? FxNumberFormat.hz(value) : FxNumberFormat.number(value)}`);
      }
    }

    for (const [name, value] of Object.entries(slot.words)) {
      parts.push(`${name}=${value}`);
    }

    return parts.join(" ");
  }

  private static printBand(band: FxEqBandDef): string
  {
    const q = band.q === FX_EQ_DEFAULT_Q[band.shape] ? "" : `:q${FxNumberFormat.number(band.q)}`;
    const shape = band.shape === "bell" ? "" : `:${band.shape}`;

    return `${FxNumberFormat.hz(band.hz)}:${FxNumberFormat.signed(band.gainDb)}${q}${shape}`;
  }

  private static paramOrder(slot: FxSlotDef): string[]
  {
    if (slot.kind === "aw") {
      return [...(FX_AIRWINDOWS[slot.arg ?? ""]?.params ?? []), "mix"];
    }

    return Object.keys(FX_KINDS[slot.kind as FxKind]?.params ?? {});
  }
}
