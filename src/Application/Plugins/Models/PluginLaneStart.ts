import { FxParamTarget } from "@/Domain/Music/Score/Models/FxParamTarget";
import { FxSlotMacroValues } from "@/Domain/Music/Score/Models/FxSlotMacroValues";
import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";

import type { PluginParameterEditor } from "./PluginParameterEditor";

export class PluginLaneStart
{
  private readonly editor: Pick<PluginParameterEditor, "details">;

  constructor(editor: Pick<PluginParameterEditor, "details">)
  {
    this.editor = editor;
  }

  async value(score: Pick<Score, "effects" | "macros">, owner: string, target: string): Promise<number | null>
  {
    const chain = score.effects.find((entry) => entry.target === owner);
    const address = FxParamTarget.is(target) ? FxParamTarget.resolve(target, chain) : null;

    if (address === null || typeof address === "string" || address.pluginParam === null || address.slot.kind !== "plugin" || address.slot.arg === null) {
      return null;
    }

    const id = address.pluginParam;
    const played = FxSlotMacroValues.of(score, owner, address.index).get(id);

    if (played !== undefined) {
      return played;
    }

    try {
      const details = await this.editor.details(`plugin/${address.slot.arg}`);

      return details.params.find((param) => param.id === id)?.value ?? null;
    } catch {
      return null;
    }
  }
}
