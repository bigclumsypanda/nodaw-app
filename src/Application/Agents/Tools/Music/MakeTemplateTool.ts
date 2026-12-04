import { ContentRecommendations } from "@/Application/Content/Models/ContentRecommendations";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";

import { STYLE_CARDS } from "../../Config/StyleCardsData";
import type { NoDawBoundTool } from "../../Interfaces/NoDawBoundTool";
import type { MusicToolContext } from "../../Models/MusicToolContext";
import { StyleCardTemplateWriter } from "../../Models/StyleCardTemplateWriter";
import { TemplateSoundUpgrades } from "../../Models/TemplateSoundUpgrades";
import { AgentToolValidation } from "../AgentToolValidation";
import { MusicToolInput } from "./MusicToolInput";

export class MakeTemplateTool
{
  static readonly definition = AgentToolValidation.defineMutationTool({
    name: "make_template",
    description:
      "Write a song skeleton from a style card into the active song in one Undo step: header (tempo/key/meter/swing), form, chords and role tracks with preset references. betterSounds names sounds on this computer above the card's suggestions in quality order; switch to them with set_sound. Replaces the song's score — pass replace: true when the song already has material. List cards with style_card.",
    hints: { destructive: true },
    inputSchema: AgentToolValidation.objectSchema({
      card: { type: "string", description: "Style card id from style_card, e.g. `synthwave`." },
      replace: { type: "boolean", description: "Replace a non-empty score." },
    }, ["card"]),
    validateFields: (input) => MusicToolInput.string(input, "card", "card", { required: true, max: 64 }) ?? MusicToolInput.boolean(input, "replace", "replace"),
  });

  static bind(context: MusicToolContext): NoDawBoundTool
  {
    return {
      ...MakeTemplateTool.definition,
      handle: AgentToolValidation.syncHandler((input) => {
        const validation = MakeTemplateTool.definition.validate(input);

        if (!validation.ok) {
          return { ok: false, error: validation.reason };
        }

        const snapshot = context.snapshot();

        if (!snapshot.ok) {
          return { ok: false, error: snapshot.error };
        }

        const id = String(input["card"]);
        const card = STYLE_CARDS.find((entry) => entry.id === id);

        if (card === undefined) {
          return { ok: false, error: `Unknown style card \`${id}\`; known cards: ${STYLE_CARDS.map((entry) => entry.id).join(", ")}.` };
        }

        if (snapshot.score.trim() !== "" && input["replace"] !== true) {
          return { ok: false, error: "The active song already has material; pass replace: true to replace it with the card skeleton, use write_tracks to add to it, or create a new song with songs." };
        }

        const upgrades = TemplateSoundUpgrades.find(context, card.template.tracks);
        const drumRoles = new Set(card.template.tracks.filter((track) => track.role === "drums").map((track) => track.id));
        const kits = upgrades.filter((upgrade) => drumRoles.has(upgrade.track));
        const text = StyleCardTemplateWriter.compose(card, new Map(kits.map((kit) => [kit.track, kit.sound])));
        const parsed = ScoreParser.parse({ text });

        if (parsed.diagnostics.length > 0) {
          return { ok: false, error: `the \`${card.id}\` template does not parse: ${parsed.diagnostics[0]?.message ?? "unknown error"}` };
        }

        const outcome = context.replaceScore(text, snapshot.revision, `Applied the \`${card.id}\` template (${card.template.form.join(" ")}).`);

        if (!outcome.ok) {
          return outcome;
        }

        const recommended = ContentRecommendations.forStyle(card, context.contentLibrary());
        const betterSounds = upgrades.filter((upgrade) => !drumRoles.has(upgrade.track));

        context.offerPacksForStyle(card.id);

        return {
          ...outcome,
          data: {
            card: card.id,
            recommendedPacks: recommended.map((pack) => ({
              pack: pack.id,
              name: pack.name,
              license: pack.license.id,
              downloadMb: Math.ceil(ContentRecommendations.downloadBytes([pack]) / 1_048_576),
            })),
            form: card.template.form,
            tracks: card.template.tracks.map((track) => ({ id: track.id, role: track.role, sound: kits.find((kit) => kit.track === track.id)?.sound ?? track.sound })),
            ...(betterSounds.length === 0 ? {} : { betterSounds }),
            revision: context.revision(),
          },
        };
      }),
    };
  }
}
