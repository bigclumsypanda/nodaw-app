import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import type { ScoreCommand } from "@/Domain/Transactions/Types/ScoreCommand";

import type { NoDawBoundTool } from "../../Interfaces/NoDawBoundTool";
import type { MusicToolContext } from "../../Models/MusicToolContext";
import { AgentToolValidation } from "../AgentToolValidation";
import { SetSongFormCommands } from "./SetSongFormCommands";
import { SetSongInputValidator } from "./SetSongInputValidator";

export class SetSongTool
{
  private static feelFields(record: Record<string, unknown>): { feel?: string | null; feelAmount?: number | null }
  {
    const feel = record["feel"];
    const amount = record["feelAmount"];

    if (feel === "default") {
      return { feel: null, feelAmount: null };
    }

    return {
      ...(typeof feel === "string" ? { feel } : {}),
      ...(typeof amount === "number" ? { feelAmount: amount } : {}),
    };
  }

  static readonly definition = AgentToolValidation.defineMutationTool({
    name: "set_song",
    description: "Set the song header (tempo, key, meter, swing, seed, feel), form, section overrides, chords and master. One call is one atomic Undo step.",
    inputSchema: AgentToolValidation.objectSchema({
      revision: { type: "string", description: "Optional: the score revision you read (get_song); a write against an older one is refused. Omitted: the current score." },
      header: {
        type: "object",
        "x-score-text": "header",
        description: 'Only the fields to change; the score\'s text works too ("tempo=92 key=D:dorian meter=4/4").',
        additionalProperties: false,
        properties: {
          tempo: { type: "number" },
          keyTonic: { type: "string" },
          keyMode: { type: "string" },
          meterNum: { type: "integer" },
          meterDen: { type: "integer" },
          swing: { type: "number" },
          seed: { type: "integer" },
          gen: { type: "integer" },
          feel: {
            type: "string",
            description: "Groove of every part: straight, laidback, pushed, swing8, swing16, shuffle, funk, hiphop, rock, jazz, latin or off; default removes it (role defaults).",
          },
          feelAmount: { type: "number", description: "0..1 strength of the feel." },
        },
      },
      form: {
        type: "array",
        "x-score-text": "form",
        description:
          'Full form in play order, e.g. [{section:"A",bars:8},{section:"B",bars:8}] (or the score\'s text "intro:4 A:8 B/calm:8"); 1 to 64 bars per entry (a longer part is several entries; an audio clip plays on over the next sections); sections left out are deleted with their clips and chords, the others keep theirs; [] clears the song.',
        items: {
          type: "object",
          additionalProperties: false,
          required: ["section", "bars"],
          properties: {
            section: { type: "string" },
            variant: { type: "string" },
            bars: { type: "integer" },
          },
        },
      },
      sections: {
        type: "array",
        "x-score-text": "sections",
        description: 'Per-section overrides (key, tempo, meter), e.g. [{section:"turn",meterNum:2,meterDen:4}] (or the score\'s text "turn meter=2/4").',
        items: {
          type: "object",
          additionalProperties: false,
          required: ["section"],
          properties: {
            section: { type: "string" },
            keyTonic: { type: "string" },
            keyMode: { type: "string" },
            tempo: { type: "number" },
            meterNum: { type: "integer" },
            meterDen: { type: "integer" },
          },
        },
      },
      chords: {
        type: "array",
        "x-score-text": "chords",
        description: 'Harmony per section, e.g. [{section:"A",symbols:["i7","IV9"]}] (or score text, a line per section: "A: i7 | IV9").',
        items: {
          type: "object",
          additionalProperties: false,
          required: ["section", "symbols"],
          properties: {
            section: { type: "string" },
            variant: { type: "string" },
            symbols: { type: "array", items: { type: "string" } },
          },
        },
      },
      master: {
        type: "object",
        description: 'Master parameters, e.g. {target:"streaming"}.',
        additionalProperties: { type: "string" },
      },
    }),
    validateFields: (input) => SetSongInputValidator.validate(input),
  });

  static bind(context: MusicToolContext): NoDawBoundTool
  {
    return {
      ...SetSongTool.definition,
      handle: AgentToolValidation.syncHandler((input) => {
        const validation = SetSongTool.definition.validate(input);

        if (!validation.ok) {
          return { ok: false, error: validation.reason };
        }

        const snapshot = context.snapshot();

        if (!snapshot.ok) {
          return { ok: false, error: snapshot.error };
        }

        const commands: ScoreCommand[] = [];
        const header = input["header"];

        if (typeof header === "object" && header !== null) {
          const record = header as Record<string, unknown>;

          commands.push({
            kind: "setHeader",
            ...(typeof record["tempo"] === "number" ? { tempo: record["tempo"] } : {}),
            ...(typeof record["keyTonic"] === "string" ? { keyTonic: record["keyTonic"] } : {}),
            ...(typeof record["keyMode"] === "string" ? { keyMode: record["keyMode"] } : {}),
            ...(typeof record["meterNum"] === "number" ? { meterNum: record["meterNum"] } : {}),
            ...(typeof record["meterDen"] === "number" ? { meterDen: record["meterDen"] } : {}),
            ...(typeof record["swing"] === "number" ? { swing: record["swing"] } : {}),
            ...(typeof record["seed"] === "number" ? { seed: record["seed"] } : {}),
            ...(typeof record["gen"] === "number" ? { gen: record["gen"] } : {}),
            ...SetSongTool.feelFields(record),
          });
        }

        const sectionCommands: ScoreCommand[] = [];

        if (Array.isArray(input["sections"])) {
          for (const entry of input["sections"]) {
            const record = entry as Record<string, unknown>;

            sectionCommands.push({
              kind: "setSection",
              section: String(record["section"]),
              ...(typeof record["keyTonic"] === "string" ? { keyTonic: record["keyTonic"] } : {}),
              ...(typeof record["keyMode"] === "string" ? { keyMode: record["keyMode"] } : {}),
              ...(typeof record["tempo"] === "number" ? { tempo: record["tempo"] } : {}),
              ...(typeof record["meterNum"] === "number" ? { meterNum: record["meterNum"] } : {}),
              ...(typeof record["meterDen"] === "number" ? { meterDen: record["meterDen"] } : {}),
            });
          }
        }

        let removedSections: readonly string[] = [];

        if (Array.isArray(input["form"])) {
          const score = ScoreParser.parse({ text: snapshot.score });
          const target = input["form"] as Array<Record<string, unknown>>;
          const targetSections = new Set(target.map((entry) => String(entry["section"])));

          const currentSections = new Set([
            ...score.form.map((entry) => entry.section),
            ...score.chords.map((line) => line.section),
            ...score.clips.map((clip) => clip.section),
          ]);

          removedSections = [...currentSections].filter((section) => !targetSections.has(section));
          commands.push(...SetSongFormCommands.build(score.form, target));
        }

        commands.push(...sectionCommands);

        if (Array.isArray(input["chords"])) {
          for (const entry of input["chords"]) {
            const record = entry as Record<string, unknown>;

            commands.push({
              kind: "setChords",
              section: String(record["section"]),
              variant: typeof record["variant"] === "string" ? record["variant"] : null,
              symbols: Array.isArray(record["symbols"]) ? record["symbols"].map(String) : [],
            });
          }
        }

        if (typeof input["master"] === "object" && input["master"] !== null) {
          const params: Record<string, string> = {};

          for (const [key, value] of Object.entries(input["master"] as Record<string, unknown>)) {
            params[key] = String(value);
          }

          commands.push({ kind: "setMaster", params });
        }

        const summary = removedSections.length === 0 ? "set_song" : `set_song; removed sections ${removedSections.join(", ")} (their clips and chords were deleted)`;

        return context.apply(String(input["revision"]), commands, summary, {
          details: removedSections.length === 0 ? {} : { removedSections },
        });
      }),
    };
  }
}
