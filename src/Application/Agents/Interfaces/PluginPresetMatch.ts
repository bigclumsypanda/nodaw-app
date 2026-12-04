import type { PluginQuality } from "@/Application/Plugins/Types/PluginQuality";

export interface PluginPresetMatch
{
  readonly id: string;
  readonly source: "plugin";
  readonly tier: "prepared" | "plugin" | "unfinished" | "effect";
  readonly rated?: PluginQuality;
  readonly plugin: string;
  readonly kind: "instrument" | "effect" | "noteEffect" | "other";
  readonly role: string | null;
  readonly category: string | null;
  readonly tags: readonly string[];
  readonly description: string | null;
  readonly articulations?: readonly string[];
  readonly playableRange?: readonly [number, number];
  readonly character?: readonly string[];
  readonly macros: readonly { readonly name: string; readonly target: string }[];
  readonly macrosChecked: false;
}
