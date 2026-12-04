import { STYLE_CARDS } from "../../Config/StyleCardsData";
import type { NoDawBoundTool } from "../../Interfaces/NoDawBoundTool";
import { AgentToolValidation } from "../AgentToolValidation";
import { MusicToolInput } from "./MusicToolInput";

export class StyleCardTool
{
  static readonly definition = AgentToolValidation.defineReadTool({
    name: "style_card",
    description: `Load a style card on demand: tempo/meter/swing ranges, harmony vocabulary, a typical form, role preset references, mix guidance and pitfalls. Cards: ${
      STYLE_CARDS.map((card) => card.id).join(", ")
    }. A genre without a card needs none: write from what you know of it. Cards suggest; they never restrict.`,
    inputSchema: AgentToolValidation.objectSchema({
      id: { type: "string", description: "One of the card ids above; omit to list them with descriptions." },
    }),
    validateFields: (input) => MusicToolInput.string(input, "id", "id", { max: 64 }),
  });

  static bind(): NoDawBoundTool
  {
    return {
      ...StyleCardTool.definition,
      handle: (input) => {
        const validation = StyleCardTool.definition.validate(input);

        if (!validation.ok) {
          return Promise.resolve({ ok: false, error: validation.reason });
        }

        const id = typeof input["id"] === "string" ? input["id"].trim() : null;

        if (id === null) {
          return Promise.resolve({
            ok: true,
            summary: `Style cards: ${STYLE_CARDS.map((card) => card.id).join(", ")}. Load one with style_card {id}.`,
            data: { cards: STYLE_CARDS.map((card) => ({ id: card.id, name: card.name, description: card.description })) },
          });
        }

        const near = STYLE_CARDS.filter((entry) => entry.id.split("-").includes(id.toLowerCase()) || entry.id.startsWith(id.toLowerCase()));
        const card = STYLE_CARDS.find((entry) => entry.id === id) ?? (near.length === 1 ? near[0] : undefined);

        if (card === undefined) {
          const nearest = StyleCardTool.nearest(id);

          return Promise.resolve({
            ok: true,
            summary: `No style card for \`${id}\`. Nearest: ${nearest.map((entry) => entry.id).join(", ")}. Load one only if it fits; otherwise write from what you know of the genre.`,
            data: { cards: nearest.map((entry) => ({ id: entry.id, name: entry.name, description: entry.description })) },
          });
        }

        return Promise.resolve({
          ok: true,
          summary: `Loaded style card \`${card.id}\` (${card.name})${card.id === id ? "" : ` for \`${id}\``}. It suggests, it does not restrict.`,
          data: { id: card.id, name: card.name, description: card.description, body: card.body },
        });
      },
    };
  }

  private static nearest(request: string): typeof STYLE_CARDS
  {
    const words = request.toLowerCase().split(/[^a-z0-9]+/u).filter((word) => word.length > 2);

    return [...STYLE_CARDS]
      .map((card) => ({ card, hits: words.filter((word) => `${card.id} ${card.name} ${card.description} ${card.body}`.toLowerCase().includes(word)).length }))
      .sort((left, right) => right.hits - left.hits)
      .slice(0, 3)
      .map((entry) => entry.card);
  }
}
