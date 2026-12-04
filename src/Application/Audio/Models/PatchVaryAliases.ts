import { PATCH_ZZFX_FIELDS } from "../Config/PatchRecipeVocabulary";
import type { PatchNode } from "../Types/PatchNode";
import type { PatchVaryDecl } from "../Types/PatchVaryDecl";

export class PatchVaryAliases
{
  static canonical(nodes: readonly PatchNode[], varies: readonly PatchVaryDecl[]): PatchVaryDecl[]
  {
    return varies.map((vary) => {
      const node = nodes.find((candidate) => candidate.id === vary.node);
      const field = node?.kind === "zzfx" ? PATCH_ZZFX_FIELDS.find((entry) => entry.aliases.includes(vary.param.toLowerCase()))?.field : undefined;

      return field === undefined ? vary : { ...vary, param: field };
    });
  }
}
