import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import type { ScoreCommand } from "@/Domain/Transactions/Types/ScoreCommand";

import type { NoDawBoundTool } from "../../Interfaces/NoDawBoundTool";
import type { MusicToolContext } from "../../Models/MusicToolContext";
import { AgentToolValidation } from "../AgentToolValidation";
import { MusicToolInput } from "./MusicToolInput";

export class MakeVariantsTool
{
  static readonly definition = AgentToolValidation.defineMutationTool({
    name: "make_variants",
    description:
      "Create an exclusive variant of a section (added to the form, base clips copied) or an additive layer of a track. Edit the copy afterwards with edit_track. Echo the revision from get_song.",
    inputSchema: AgentToolValidation.objectSchema({
      revision: { type: "string", description: "Optional: the score revision you read (get_song); a write against an older one is refused. Omitted: the current score." },
      variants: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["section", "variant"],
          properties: {
            section: { type: "string" },
            variant: { type: "string" },
            bars: { type: "integer", minimum: 1, description: "Form entry length (defaults to the first entry of that section)." },
            copy: { type: "boolean", description: "Copy the base clips into the variant (default true)." },
          },
        },
      },
      layers: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["name", "parent", "level"],
          properties: {
            name: { type: "string" },
            parent: { type: "string" },
            level: { type: "integer", minimum: 1 },
            sound: { type: "string" },
          },
        },
      },
    }),
    validateFields: (input) => {
      const revision = MusicToolInput.string(input, "revision", "revision", { required: true, max: 128 });

      if (revision !== null) {
        return revision;
      }

      if (input["variants"] === undefined && input["layers"] === undefined) {
        return "make_variants needs variants or layers";
      }

      if (input["variants"] !== undefined) {
        const variants = MusicToolInput.array(input["variants"], "variants", 32);

        if (variants !== null) {
          return variants;
        }

        for (const [index, entry] of (input["variants"] as unknown[]).entries()) {
          const item = `variants[${index}]`;
          const recordProblem = MusicToolInput.record(entry, item);

          if (recordProblem !== null) {
            return recordProblem;
          }

          const variant = entry as Record<string, unknown>;

          const problem = MusicToolInput.string(variant, "section", `${item}.section`, { required: true, max: 64 })
            ?? MusicToolInput.string(variant, "variant", `${item}.variant`, { required: true, max: 64 })
            ?? MusicToolInput.number(variant, "bars", `${item}.bars`, { integer: true, min: 1, max: 64 })
            ?? MusicToolInput.number(variant, "index", `${item}.index`, { integer: true, min: 0 })
            ?? MusicToolInput.boolean(variant, "copy", `${item}.copy`);

          if (problem !== null) {
            return problem;
          }
        }
      }

      if (input["layers"] !== undefined) {
        const layers = MusicToolInput.array(input["layers"], "layers", 32);

        if (layers !== null) {
          return layers;
        }

        for (const [index, entry] of (input["layers"] as unknown[]).entries()) {
          const item = `layers[${index}]`;
          const recordProblem = MusicToolInput.record(entry, item);

          if (recordProblem !== null) {
            return recordProblem;
          }

          const layer = entry as Record<string, unknown>;

          const problem = MusicToolInput.string(layer, "name", `${item}.name`, { required: true, max: 64 })
            ?? MusicToolInput.string(layer, "parent", `${item}.parent`, { required: true, max: 64 })
            ?? MusicToolInput.number(layer, "level", `${item}.level`, { integer: true, min: 1, max: 8 })
            ?? MusicToolInput.string(layer, "sound", `${item}.sound`, { max: 128 });

          if (problem !== null) {
            return problem;
          }
        }
      }

      return null;
    },
  });

  static bind(context: MusicToolContext): NoDawBoundTool
  {
    return {
      ...MakeVariantsTool.definition,
      handle: AgentToolValidation.syncHandler((input) => {
        const validation = MakeVariantsTool.definition.validate(input);

        if (!validation.ok) {
          return { ok: false, error: validation.reason };
        }

        const snapshot = context.snapshot();

        if (!snapshot.ok) {
          return { ok: false, error: snapshot.error };
        }

        const score = ScoreParser.parse({ text: snapshot.score });
        const commands: ScoreCommand[] = [];

        if (Array.isArray(input["variants"])) {
          for (const entry of input["variants"] as Array<Record<string, unknown>>) {
            const section = String(entry["section"]);
            const variant = String(entry["variant"]);

            const known = score.form.some((item) => item.section === section)
              || score.sections.some((item) => item.name === section)
              || score.chords.some((line) => line.section === section)
              || score.clips.some((clip) => clip.section === section);

            if (!known) {
              const knownSections = [
                ...new Set([
                  ...score.form.map((item) => item.section),
                  ...score.sections.map((item) => item.name),
                  ...score.chords.map((line) => line.section),
                  ...score.clips.map((clip) => clip.section),
                ]),
              ];

              return {
                ok: false,
                error: `variants: unknown section \`${section}\`; known sections: ${knownSections.join(", ")}.`,
              };
            }

            const inForm = score.form.some((item) => item.section === section && item.variant === variant);

            if (!inForm) {
              const base = score.form.find((item) => item.section === section);
              const bars = typeof entry["bars"] === "number" ? entry["bars"] : base?.bars ?? 4;
              const lastBase = score.form.reduce((last, item, index) => (item.section === section && (item.variant ?? null) === null ? index : last), -1);
              let index = score.form.length;

              if (typeof entry["index"] === "number") {
                index = entry["index"];
              } else if (lastBase >= 0) {
                index = lastBase + 1;
              }

              commands.push({ kind: "insertFormEntry", index, section, variant, bars });
            }

            if (entry["copy"] !== false) {
              const baseClips = score.clips.filter((clip) => clip.section === section && clip.variant === null && clip.occurrence === null);

              for (const clip of baseClips) {
                commands.push({
                  kind: "setClip",
                  address: { track: clip.track, section, occurrence: null, variant },
                  patch: {
                    kind: clip.kind,
                    ...(clip.refTarget === null ? {} : { ref: clip.refTarget }),
                    ...(clip.pattern === null ? {} : { pattern: clip.pattern }),
                    ...(Object.keys(clip.params).length === 0 ? {} : { params: clip.params }),
                  },
                });
              }
            }
          }
        }

        if (Array.isArray(input["layers"])) {
          for (const layer of input["layers"] as Array<Record<string, unknown>>) {
            commands.push({
              kind: "setLayer",
              name: String(layer["name"]),
              parent: String(layer["parent"]),
              level: typeof layer["level"] === "number" ? layer["level"] : 1,
              ...(typeof layer["sound"] === "string" ? { sound: layer["sound"] } : {}),
            });
          }
        }

        return context.apply(String(input["revision"]), commands, "make_variants");
      }),
    };
  }
}
