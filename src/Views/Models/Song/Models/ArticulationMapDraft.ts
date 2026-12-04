import { ARTICULATION_NAMES } from "@/Domain/Music/Expansion/Config/PlayingTechniques";
import type { PluginArticulation, PluginArticulationMap, PluginArticulationOutput } from "@/Domain/Project/Types/PluginArticulationMap";
import type { ArticulationOutputType } from "@/Views/Models/Song/Types/ArticulationOutputType";

export class ArticulationMapDraft
{
  static readonly EMPTY: PluginArticulationMap = { articulations: {}, defaultName: null, source: "manual" };

  static add(map: PluginArticulationMap): PluginArticulationMap
  {
    const name = ARTICULATION_NAMES.find((candidate) => !Object.hasOwn(map.articulations, candidate));

    if (name === undefined) {
      return map;
    }

    return ArticulationMapDraft.manual(map, { ...map.articulations, [name]: { title: "", outputs: [ArticulationMapDraft.output("note")] } }, map.defaultName ?? name);
  }

  static rename(map: PluginArticulationMap, from: string, to: string): PluginArticulationMap
  {
    if (from === to || Object.hasOwn(map.articulations, to) || !ARTICULATION_NAMES.includes(to)) {
      return map;
    }

    const articulations = Object.fromEntries(Object.entries(map.articulations).map(([name, articulation]) => [name === from ? to : name, articulation]));

    return ArticulationMapDraft.manual(map, articulations, map.defaultName === from ? to : map.defaultName);
  }

  static remove(map: PluginArticulationMap, name: string): PluginArticulationMap
  {
    const articulations = Object.fromEntries(Object.entries(map.articulations).filter(([candidate]) => candidate !== name));

    return ArticulationMapDraft.manual(map, articulations, map.defaultName === name ? (Object.keys(articulations)[0] ?? null) : map.defaultName);
  }

  static change(map: PluginArticulationMap, name: string, edit: (articulation: PluginArticulation) => PluginArticulation): PluginArticulationMap
  {
    const articulation = map.articulations[name];

    return articulation === undefined ? map : ArticulationMapDraft.manual(map, { ...map.articulations, [name]: edit(articulation) }, map.defaultName);
  }

  static setDefault(map: PluginArticulationMap, name: string | null): PluginArticulationMap
  {
    return name === null || Object.hasOwn(map.articulations, name) ? { ...map, defaultName: name } : map;
  }

  static output(type: ArticulationOutputType, channel = 0): PluginArticulationOutput
  {
    switch (type) {
      case "note":
        return { type, key: 24, velocity: 100, channel, hold: false };
      case "cc":
        return { type, controller: 32, value: 1, channel };
      case "program":
        return { type, program: 0, channel };
      default:
        return { type: "route", channel };
    }
  }

  static set(output: PluginArticulationOutput, field: string, value: number | boolean): PluginArticulationOutput
  {
    if (typeof value === "boolean") {
      return output.type === "note" && field === "hold" ? { ...output, hold: value } : output;
    }

    const max = field === "channel" ? 15 : 127;
    const number = Math.max(field === "velocity" ? 1 : 0, Math.min(max, Math.round(Number.isFinite(value) ? value : 0)));

    return Object.hasOwn(output, field) ? ({ ...output, [field]: number }) : output;
  }

  static key(text: string): number | null
  {
    const trimmed = text.trim();

    if (/^\d{1,3}$/u.test(trimmed)) {
      const number = Number(trimmed);

      return number <= 127 ? number : null;
    }

    const match = /^([a-g])([#b]?)(-?\d)$/iu.exec(trimmed);

    if (match === null) {
      return null;
    }

    const steps: Readonly<Record<string, number>> = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 };
    const accidental = ({ "#": 1, b: -1 } as Readonly<Record<string, number>>)[match[2] ?? ""] ?? 0;
    const key = (Number(match[3]) + 1) * 12 + (steps[(match[1] ?? "c").toLowerCase()] ?? 0) + accidental;

    return key >= 0 && key <= 127 ? key : null;
  }

  // Key name in the score's octave numbering (`C4` is 60).
  static keyName(key: number): string
  {
    const names = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

    return `${names[key % 12] ?? "C"}${Math.floor(key / 12) - 1}`;
  }

  private static manual(map: PluginArticulationMap, articulations: Record<string, PluginArticulation>, defaultName: string | null): PluginArticulationMap
  {
    return { articulations, defaultName, source: map.source };
  }
}
