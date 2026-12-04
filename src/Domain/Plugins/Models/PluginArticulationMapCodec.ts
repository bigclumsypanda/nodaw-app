import { ARTICULATION_NAMES } from "@/Domain/Music/Expansion/Config/PlayingTechniques";
import type { PluginArticulation, PluginArticulationMap, PluginArticulationOutput } from "@/Domain/Project/Types/PluginArticulationMap";

import { PLUGIN_ARTICULATION_LIMITS, PLUGIN_ARTICULATION_SOURCES } from "../Config/PluginArticulationLimits";

// Untrusted JSON (project file, sound library): every field bounded, MIDI values in range, nothing unknown.
export class PluginArticulationMapCodec
{
  static title(text: string): string
  {
    let title = "";

    for (const character of text.replace(/[\p{Cc}\s]+/gu, " ").trim()) {
      if (title.length + character.length > PLUGIN_ARTICULATION_LIMITS.maxTitleLength) {
        break;
      }

      title += character;
    }

    return title.trimEnd();
  }

  static decode(value: unknown): PluginArticulationMap
  {
    const record = PluginArticulationMapCodec.object(value, ["articulations", "defaultName", "source"]);
    const entries = Object.entries(PluginArticulationMapCodec.object(record["articulations"]));
    const source = record["source"];
    const defaultName = record["defaultName"];

    if (entries.length > PLUGIN_ARTICULATION_LIMITS.maxArticulations) {
      throw new Error(`a plugin sound maps at most ${PLUGIN_ARTICULATION_LIMITS.maxArticulations} articulations`);
    }

    if (!PLUGIN_ARTICULATION_SOURCES.includes(source as PluginArticulationMap["source"])) {
      throw new Error("an articulation map comes from vst3, reabank or manual");
    }

    const articulations: Record<string, PluginArticulation> = {};

    for (const [name, entry] of entries) {
      if (!ARTICULATION_NAMES.includes(name)) {
        throw new Error(`\`${name}\` is not an articulation NoDAW knows`);
      }

      articulations[name] = PluginArticulationMapCodec.articulation(entry);
    }

    if (defaultName !== null && (typeof defaultName !== "string" || !Object.hasOwn(articulations, defaultName))) {
      throw new Error("the default articulation must be one of the map's");
    }

    return { articulations, defaultName, source: source as PluginArticulationMap["source"] };
  }

  private static articulation(value: unknown): PluginArticulation
  {
    const record = PluginArticulationMapCodec.object(value, ["title", "outputs"]);
    const title = record["title"];
    const outputs = record["outputs"];

    if (typeof title !== "string" || title.length > PLUGIN_ARTICULATION_LIMITS.maxTitleLength || /\p{Cc}/u.test(title)) {
      throw new Error("an articulation title is one short line");
    }

    if (!Array.isArray(outputs) || outputs.length > PLUGIN_ARTICULATION_LIMITS.maxOutputs) {
      throw new Error(`an articulation sends at most ${PLUGIN_ARTICULATION_LIMITS.maxOutputs} events`);
    }

    return { title, outputs: outputs.map((output: unknown) => PluginArticulationMapCodec.output(output)) };
  }

  private static output(value: unknown): PluginArticulationOutput
  {
    const type = PluginArticulationMapCodec.object(value)["type"];

    const fields: Readonly<Record<string, readonly string[]>> = {
      note: ["type", "key", "velocity", "channel", "hold"],
      cc: ["type", "controller", "value", "channel"],
      program: ["type", "program", "channel"],
      route: ["type", "channel"],
    };

    const known = typeof type === "string" ? fields[type] : undefined;

    if (known === undefined) {
      throw new Error("an articulation event is a note, cc, program or route");
    }

    const record = PluginArticulationMapCodec.object(value, known);

    const byte = (field: string, max = 127): number => {
      const number = record[field];

      if (typeof number !== "number" || !Number.isInteger(number) || number < 0 || number > max) {
        throw new Error(`articulation event field \`${field}\` must be 0..${max}`);
      }

      return number;
    };

    const channel = byte("channel", 15);

    switch (type) {
      case "note": {
        if (typeof record["hold"] !== "boolean") {
          throw new Error("a keyswitch says whether it is held");
        }

        return { type, key: byte("key"), velocity: Math.max(1, byte("velocity")), channel, hold: record["hold"] };
      }

      case "cc":
        return { type, controller: byte("controller"), value: byte("value"), channel };
      case "program":
        return { type, program: byte("program"), channel };
      default:
        return { type: "route", channel };
    }
  }

  private static object(value: unknown, fields?: readonly string[]): Record<string, unknown>
  {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      throw new Error("an articulation map entry must be an object");
    }

    const record = value as Record<string, unknown>;

    if (fields !== undefined && (Object.keys(record).some((key) => !fields.includes(key)) || fields.some((key) => !Object.hasOwn(record, key)))) {
      throw new Error(`an articulation map entry has the fields ${fields.join(", ")}`);
    }

    return record;
  }
}
