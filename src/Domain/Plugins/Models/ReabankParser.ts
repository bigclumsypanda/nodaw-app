import type { PluginArticulationOutput } from "@/Domain/Project/Types/PluginArticulationMap";

import { REABANK_LIMITS } from "../Config/ReabankLimits";
import type { ReabankArticulation, ReabankBank } from "../Types/ReabankBank";
import type { ReabankParsedBank as ParsedBank } from "../Types/ReabankParsedBank";

// Untrusted text: lines, banks and articulations are bounded; anything malformed is left out.
export class ReabankParser
{
  static parse(text: string): ReabankBank[]
  {
    const banks: ParsedBank[] = [];
    let current: ParsedBank | null = null;
    let metadata = new Map<string, string>();

    for (const raw of text.slice(0, REABANK_LIMITS.maxBytes).split(/\r?\n/u)) {
      const line = raw.trim().slice(0, REABANK_LIMITS.maxLineLength);

      if (line.startsWith("//!")) {
        for (const [key, value] of ReabankParser.properties(line.slice(3))) {
          if (!metadata.has(key)) {
            metadata.set(key, value);
          }
        }

        continue;
      }

      if (line === "" || line.startsWith("//")) {
        continue;
      }

      const bank = /^bank\s+[\d*]+\s+[\d*]+\s+(.+)$/iu.exec(line);

      if (bank !== null) {
        current = null;

        if (banks.length < REABANK_LIMITS.maxBanks && !ReabankParser.hidden(metadata)) {
          current = { name: (metadata.get("n") ?? bank[1] ?? "").trim(), group: metadata.get("g") ?? "", id: metadata.get("id") ?? null, clone: metadata.get("clone") ?? null, articulations: [] };
          banks.push(current);
        }

        metadata = new Map();
        continue;
      }

      const program = /^(\d{1,3})\s+(.+)$/u.exec(line);

      if (program !== null && current !== null && current.articulations.length < REABANK_LIMITS.maxArticulations && !ReabankParser.hidden(metadata)) {
        current.articulations.push({ program: Number(program[1]), name: (program[2] ?? "").trim(), icon: metadata.get("i") ?? null, ...ReabankParser.outputs(metadata.get("o") ?? "") });
      }

      metadata = new Map();
    }

    return banks
      .map(({ name, group, articulations }, index) => ({ name, group, articulations: articulations.length === 0 ? ReabankParser.cloned(banks, index) : articulations }))
      .filter((bank) => bank.articulations.length > 0);
  }

  private static cloned(banks: readonly ParsedBank[], index: number): readonly ReabankArticulation[]
  {
    let bank = banks[index];

    for (let depth = 0; depth < 8 && bank !== undefined; depth += 1) {
      if (bank.articulations.length > 0) {
        return bank.articulations;
      }

      const clone = bank.clone;

      if (clone === null) {
        return [];
      }

      bank = banks.find((source) => source.id === clone || `${source.group}/${source.name}` === clone);
    }

    return [];
  }

  private static properties(text: string): Array<[string, string]>
  {
    return [...text.matchAll(/(\w+)=(?:"([^"]*)"|(\S+))/gu)].map((match) => [match[1] ?? "", (match[2] ?? match[3] ?? "").replaceAll("&quot;", '"')]);
  }

  private static hidden(metadata: ReadonlyMap<string, string>): boolean
  {
    return (metadata.get("f") ?? "").split(",").includes("hidden");
  }

  private static outputs(spec: string): { outputs: PluginArticulationOutput[]; skipped: number }
  {
    const outputs: PluginArticulationOutput[] = [];
    let route: number | null = null;
    let skipped = 0;

    for (const part of spec.split("/").filter((entry) => entry !== "").slice(0, 16)) {
      const match = /^(-?)([a-z-]*)(?:@(-|\d{0,2})(?:\.\d{0,2})?)?(?::([\d,-]+))?(%\d+)?$/u.exec(part);

      if (match === null || match[5] !== undefined) {
        skipped += 1;
        continue;
      }

      const [, unrouted, type = "", at, args = ""] = match;
      const channel = at === undefined || at === "" || at === "-" ? null : Number(at) - 1;
      const numbers = args === "" ? [] : args.split(",").map(Number);

      if (channel !== null && (channel < 0 || channel > 15)) {
        skipped += 1;
        continue;
      }

      if (channel !== null && unrouted === "" && at !== "-") {
        if (route !== null && route !== channel) {
          skipped += 1;
        }

        route ??= channel;
      }

      const output = ReabankParser.output(type, numbers, channel ?? 0);

      if (output === null) {
        skipped += type === "" ? 0 : 1;
      } else {
        outputs.push(output);
      }
    }

    return { outputs: route === null || route === 0 ? outputs : [...outputs, { type: "route", channel: route }], skipped };
  }

  private static output(type: string, args: readonly number[], channel: number): PluginArticulationOutput | null
  {
    const [first, second] = args;
    const byte = (value: number | undefined): value is number => value !== undefined && Number.isInteger(value) && value >= 0 && value <= 127;

    if (type === "program" && byte(first)) {
      return { type: "program", program: first, channel };
    }

    if (type === "cc" && byte(first) && byte(second)) {
      return { type: "cc", controller: first, value: second, channel };
    }

    if ((type === "note" || type === "note-hold") && byte(first)) {
      return { type: "note", key: first, velocity: byte(second) && second > 0 ? second : 127, channel, hold: type === "note-hold" };
    }

    return null;
  }
}
