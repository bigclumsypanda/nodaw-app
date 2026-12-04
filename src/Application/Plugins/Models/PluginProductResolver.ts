import { INSTRUMENT_KINDS } from "../Config/InstrumentKindsConfig";
import { PLUGIN_PRODUCTS } from "../Config/PluginProductCatalog";
import { PLUGIN_EDITION_WORD, PLUGIN_FORMAT_WORD, PLUGIN_LETTER_DIGIT } from "../Config/PluginProductMatching";
import type { IndexedPlugin } from "../Interfaces/IndexedPlugin";
import type { PluginProduct } from "../Interfaces/PluginProduct";
import type { PluginQualityOverride } from "../Interfaces/PluginQualityOverride";
import type { PluginQualityProfile } from "../Interfaces/PluginQualityProfile";
import type { InstrumentKind } from "../Types/InstrumentKind";
import { PluginKindGuess } from "./PluginKindGuess";

export class PluginProductResolver
{
  static profile(plugin: Pick<IndexedPlugin, "id" | "name" | "vendor" | "kind">, override: PluginQualityOverride | undefined): PluginQualityProfile
  {
    const product = PluginProductResolver.product(plugin);
    const named = product === undefined && plugin.kind === "instrument" ? PluginKindGuess.fromName(plugin.name) : [];
    const kinds = product?.instrumentKinds ?? named;
    const disabled = new Set(override?.disabledKinds ?? []);

    return {
      rating: override?.quality ?? null,
      kinds,
      kindsFrom: PluginProductResolver.kindsFrom(product, kinds),
      allowed: INSTRUMENT_KINDS.filter((kind) => !disabled.has(kind)),
      container: product?.container ?? false,
      presetsAreFinished: product?.presetsAreFinished ?? true,
      product: product?.name ?? null,
    };
  }

  private static kindsFrom(product: PluginProduct | undefined, kinds: readonly InstrumentKind[]): PluginQualityProfile["kindsFrom"]
  {
    if (kinds.length === 0) {
      return null;
    }

    return product === undefined ? "name" : "product";
  }

  static product(plugin: Pick<IndexedPlugin, "id" | "name" | "vendor" | "kind">): PluginProduct | undefined
  {
    const byId = PLUGIN_PRODUCTS.find((product) => product.ids?.includes(plugin.id) === true);

    if (byId !== undefined) {
      return byId;
    }

    const name = PluginProductResolver.normalize(plugin.name);
    const vendor = ` ${PluginProductResolver.normalize(plugin.vendor)} `;

    return PLUGIN_PRODUCTS.find((product) => {
      const sameKind = plugin.kind !== "instrument" && plugin.kind !== "effect" ? true : plugin.kind === product.kind;
      const sameVendor = product.vendor === "" || vendor.includes(` ${product.vendor} `);

      return sameKind && sameVendor && product.names.some((candidate) => PluginProductResolver.names(name, PluginProductResolver.normalize(candidate)));
    });
  }

  private static names(name: string, product: string): boolean
  {
    if (name === product) {
      return true;
    }

    if (!name.startsWith(`${product} `)) {
      return false;
    }

    return name.slice(product.length + 1).split(" ").every((word) => PLUGIN_EDITION_WORD.test(word));
  }

  private static normalize(text: string): string
  {
    return text.toLowerCase().normalize("NFKD").replace(PLUGIN_FORMAT_WORD, " ").replace(/[^a-z0-9]+/gu, " ").replace(PLUGIN_LETTER_DIGIT, "$1 $2").replace(/ +/gu, " ").trim();
  }
}
