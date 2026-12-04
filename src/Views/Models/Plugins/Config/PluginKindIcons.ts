import { type LucideIcon, Music, Piano, Puzzle, SlidersHorizontal } from "lucide-react";

import type { PluginManagerRow } from "@/Application/Plugins/Interfaces/PluginManagerRow";

export const PLUGIN_KIND_ICONS = {
  instrument: Piano,
  effect: SlidersHorizontal,
  noteEffect: Music,
  other: Puzzle,
} satisfies Record<PluginManagerRow["kind"], LucideIcon>;
