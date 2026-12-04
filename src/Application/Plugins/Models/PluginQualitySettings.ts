import { INSTRUMENT_KINDS } from "../Config/InstrumentKindsConfig";
import type { PluginQualityOverride } from "../Interfaces/PluginQualityOverride";
import type { InstrumentKind } from "../Types/InstrumentKind";
import type { PluginQuality } from "../Types/PluginQuality";

export class PluginQualitySettings
{
  private static readonly QUALITIES: readonly PluginQuality[] = ["pro", "good", "basic"];

  static valid(stored: Readonly<Record<string, unknown>> | undefined): Record<string, PluginQualityOverride>
  {
    const valid: Record<string, PluginQualityOverride> = {};

    for (const [id, entry] of Object.entries(stored ?? {})) {
      const override = PluginQualitySettings.entry(entry);

      if (override !== null) {
        valid[id] = override;
      }
    }

    return valid;
  }

  static with(
    settings: Readonly<Record<string, PluginQualityOverride>>,
    id: string,
    change: { readonly quality: PluginQuality | "none" } | { readonly disabledKinds: readonly InstrumentKind[] },
  ): Record<string, PluginQualityOverride>
  {
    const others = Object.fromEntries(Object.entries(settings).filter(([plugin]) => plugin !== id));
    const next: { quality?: PluginQuality; disabledKinds?: readonly InstrumentKind[] } = { ...settings[id] };

    if ("quality" in change) {
      delete next.quality;

      if (change.quality !== "none") {
        next.quality = change.quality;
      }
    } else {
      delete next.disabledKinds;

      const disabled = INSTRUMENT_KINDS.filter((kind) => change.disabledKinds.includes(kind));

      if (disabled.length > 0) {
        next.disabledKinds = disabled;
      }
    }

    return Object.keys(next).length === 0 ? others : { ...others, [id]: next };
  }

  private static entry(entry: unknown): PluginQualityOverride | null
  {
    if (typeof entry !== "object" || entry === null) {
      return null;
    }

    const quality = (entry as { quality?: unknown }).quality;
    const disabled = (entry as { disabledKinds?: unknown }).disabledKinds;
    const validQuality = PluginQualitySettings.QUALITIES.find((known) => known === quality);
    const validDisabled = Array.isArray(disabled) ? INSTRUMENT_KINDS.filter((kind) => disabled.includes(kind)) : [];

    if (validQuality === undefined && validDisabled.length === 0) {
      return null;
    }

    return { ...(validQuality === undefined ? {} : { quality: validQuality }), ...(validDisabled.length === 0 ? {} : { disabledKinds: validDisabled }) };
  }
}
