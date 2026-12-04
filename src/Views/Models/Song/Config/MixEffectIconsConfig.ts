import { Activity, ArrowUpToLine, ChevronsDownUp, Church, Flame, MoveHorizontal, Puzzle, Radio, Repeat2, SlidersVertical, Waves, Zap } from "lucide-react";
import type { LucideIcon } from "lucide-react";

export const MIX_EFFECT_KIND_ICONS: Readonly<Record<string, LucideIcon>> = {
  eq: SlidersVertical,
  comp: ChevronsDownUp,
  transient: Zap,
  limit: ArrowUpToLine,
  sat: Flame,
  aw: Radio,
  chorus: Waves,
  tremolo: Activity,
  width: MoveHorizontal,
  delay: Repeat2,
  reverb: Church,
  plugin: Puzzle,
};

export const MIX_PLUGIN_LIST_ALL = "all";

export const MIX_PLUGIN_LIST_ITEM_CLASS =
  "group/choice h-7 w-full justify-start gap-1.5 px-2 text-xs font-normal text-foreground/85 data-[state=on]:bg-primary/10 data-[state=on]:font-medium data-[state=on]:text-primary";
