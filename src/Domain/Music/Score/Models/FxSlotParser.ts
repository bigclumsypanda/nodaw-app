import { FX_AIRWINDOWS, FX_DELAY_NOTES, FX_EQ_DEFAULT_Q, FX_EQ_SHAPES, FX_KINDS, FX_LIMITS } from "../../Score/Config/FxKinds";
import type { FxKind } from "../../Score/Config/FxKinds";
import { SCORE_PLUGIN_SOUND_REFERENCE } from "../../Score/Config/ScorePatterns";
import type { FxEqBandDef, FxSlotDef } from "../../Score/Types/ScoreAst";
import { FxNumberFormat } from "./FxNumberFormat";
import { FxStopPositions } from "./FxStopPositions";

export class FxSlotParser
{
  private static readonly POSITIONS_HINT = "tapestop: name where it stops, `@<bar>[.<beat>]` of the song, several with commas, e.g. `tapestop @8.3,16 beats=2`";
  private static readonly SLOT_NAME = /^[a-z][a-z0-9-]{0,23}$/u;
  private static readonly TRACK = /^[A-Za-z0-9][A-Za-z0-9_-]*(?:\/[A-Za-z0-9][A-Za-z0-9_-]*)?$/u;
  private static readonly BAND = /^(\d+(?:\.\d+)?)(k?):([+-]?\d+(?:\.\d+)?)((?::q\d+(?:\.\d+)?)?)((?::[a-z]+)?)$/u;

  static parse(text: string): FxSlotDef | string
  {
    const [head = "", ...tokens] = text.split(/\s+/u);
    const at = head.indexOf("@");
    const kind = at === -1 ? head : head.slice(0, at);
    const name = at === -1 ? null : head.slice(at + 1);
    const spec = (FX_KINDS as Record<string, (typeof FX_KINDS)[FxKind] | undefined>)[kind];

    if (spec === undefined) {
      return `Unknown effect \`${kind}\`; use ${Object.keys(FX_KINDS).join(", ")}.`;
    }

    if (name !== null && !FxSlotParser.SLOT_NAME.test(name)) {
      return `Slot name \`${name}\` is lowercase letters, digits and dashes, starting with a letter.`;
    }

    const slot = {
      kind,
      name,
      bypass: false,
      arg: null as string | null,
      bands: [] as FxEqBandDef[],
      flags: [] as string[],
      params: {} as Record<string, number>,
      words: {} as Record<string, string>,
    };

    for (const token of tokens) {
      const problem = FxSlotParser.token(slot, token);

      if (problem !== null) {
        return `${kind}: ${problem}`;
      }
    }

    return FxSlotParser.complete(slot);
  }

  private static token(
    slot: { kind: string; bypass: boolean; arg: string | null; bands: FxEqBandDef[]; flags: string[]; params: Record<string, number>; words: Record<string, string> },
    token: string,
  ): string | null
  {
    const spec = FX_KINDS[slot.kind as FxKind];
    const equals = token.indexOf("=");

    if (token === "off") {
      slot.bypass = true;

      return null;
    }

    if (equals > 0) {
      return FxSlotParser.param(slot, token.slice(0, equals), token.slice(equals + 1));
    }

    if ((spec.flags as readonly string[]).includes(token)) {
      slot.flags = [...new Set([...slot.flags, token])];

      return null;
    }

    if (spec.args === "bands") {
      const band = FxSlotParser.band(token);

      if (typeof band === "string") {
        return band;
      }

      slot.bands.push(band);

      return null;
    }

    if (spec.args !== "none" && slot.arg === null) {
      slot.arg = token;

      return null;
    }

    return `unexpected \`${token}\``;
  }

  private static param(slot: { kind: string; arg: string | null; params: Record<string, number>; words: Record<string, string> }, name: string, raw: string): string | null
  {
    const spec = FX_KINDS[slot.kind as FxKind];

    if ((spec.words as readonly string[]).includes(name)) {
      if (!FxSlotParser.TRACK.test(raw)) {
        return `\`${name}=\` names a track`;
      }

      slot.words[name] = raw;

      return null;
    }

    const range = (spec.params as Record<string, { range: readonly [number, number] } | undefined>)[name]?.range ?? (slot.kind === "aw" ? [0, 1] : undefined);
    const value = name === "hp" || name === "lp" ? FxNumberFormat.parseHz(raw) : Number(raw);

    if (range === undefined) {
      return `unknown parameter \`${name}\``;
    }

    if (!Number.isFinite(value) || value < range[0] || value > range[1]) {
      return `\`${name}\` lies within ${range[0]}..${range[1]}; got \`${raw}\``;
    }

    slot.params[name] = value;

    return null;
  }

  private static band(token: string): FxEqBandDef | string
  {
    const match = FxSlotParser.BAND.exec(token.toLowerCase());

    if (match === null) {
      return `\`${token}\` is not a band \`<hz>:<gain>[:q<q>][:<shape>]\``;
    }

    const hz = FxNumberFormat.kilo(Number(match[1]), match[2] === "k");
    const gainDb = Number(match[3]);
    const shapeWord = (match[5] ?? "").slice(1) || "bell";
    const shape = FX_EQ_SHAPES.find((candidate) => candidate === shapeWord);

    if (shape === undefined) {
      return `band shape \`${shapeWord}\` is ${FX_EQ_SHAPES.join(", ")}`;
    }

    const q = match[4] === "" || match[4] === undefined ? FX_EQ_DEFAULT_Q[shape] : Number(match[4].slice(2));

    if (hz < 20 || hz > 20_000 || Math.abs(gainDb) > 24 || q < 0.1 || q > 10) {
      return `band \`${token}\` needs 20 Hz..20 kHz, ±24 dB and q 0.1..10`;
    }

    return { hz, gainDb: shape === "lowcut" || shape === "highcut" ? 0 : gainDb, q, shape };
  }

  private static complete(slot: FxSlotDef): FxSlotDef | string
  {
    const cuts = (slot.params["hp"] === undefined ? 0 : 1) + (slot.params["lp"] === undefined ? 0 : 1);

    switch (FX_KINDS[slot.kind as FxKind].args) {
      case "bands":
        return slot.bands.length + cuts <= FX_LIMITS.maxBands ? slot : `eq: at most ${FX_LIMITS.maxBands} bands with hp/lp`;

      case "note":
        return slot.arg === null || FX_DELAY_NOTES[slot.arg] !== undefined ? slot : `delay: \`${slot.arg}\` is a note value (${Object.keys(FX_DELAY_NOTES).join(", ")}) or \`ms=\``;

      case "space":
        return slot.arg !== null && /^[a-z][a-z0-9-]*$/u.test(slot.arg) ? slot : "reverb: name a space, e.g. `reverb plate-dark mix=0.2`";

      case "algorithm":
        return FxSlotParser.algorithm(slot);

      case "plugin":
        return slot.arg !== null && SCORE_PLUGIN_SOUND_REFERENCE.test(`plugin/${slot.arg}`) ? slot : "plugin: name a plugin sound, e.g. `plugin dragonfly-plate/vocal`";

      case "positions":
        return slot.arg !== null && FxStopPositions.parse(slot.arg) !== null ? slot : FxSlotParser.POSITIONS_HINT;

      default:
        return slot;
    }
  }

  private static algorithm(slot: FxSlotDef): FxSlotDef | string
  {
    const algorithm = FX_AIRWINDOWS[slot.arg ?? ""];

    if (algorithm === undefined) {
      return `aw: name an algorithm (${Object.keys(FX_AIRWINDOWS).join(", ")})`;
    }

    const unknown = Object.keys(slot.params).find((name) => name !== "mix" && !algorithm.params.includes(name));

    return unknown === undefined ? slot : `aw: ${slot.arg ?? ""} has no parameter \`${unknown}\` (${algorithm.params.join(", ")})`;
  }
}
