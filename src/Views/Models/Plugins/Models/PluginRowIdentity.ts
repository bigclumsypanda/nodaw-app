import type { TFunction } from "i18next";

import type { PluginManagerRow } from "@/Application/Plugins/Interfaces/PluginManagerRow";

export class PluginRowIdentity
{
  static text(row: Pick<PluginManagerRow, "quality">, t: TFunction<"plugins">): string | null
  {
    const { product, kinds, container } = row.quality;
    const played = kinds.map((kind) => t(`instrumentKind.${kind}`)).join(", ");

    if (product === null) {
      return kinds.length === 0 ? null : t("list.identity.name", { kinds: played });
    }

    if (container) {
      return `${t("list.identity.product", { product })} · ${t("list.identity.sampler")}`;
    }

    return kinds.length === 0 ? t("list.identity.product", { product }) : t("list.identity.productKinds", { product, kinds: played });
  }
}
