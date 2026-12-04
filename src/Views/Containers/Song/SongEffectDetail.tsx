import { usePluginSoundSummary } from "@/Views/Hooks/Plugins/usePluginSoundSummary";
import { cn } from "@/Views/Lib/Cn/cn";
import type { SongEffectDetailProps } from "@/Views/Models/Song/Interfaces/SongEffectDetailProps";
import { FxSlotSummary } from "@/Views/Models/Song/Models/FxSlotSummary";

export function SongEffectDetail({ slot }: SongEffectDetailProps)
{
  const plugin = usePluginSoundSummary(slot.kind === "plugin" && slot.arg !== null ? `plugin/${slot.arg}` : null);

  return <span className={cn("min-w-0 flex-1 truncate text-[11px] text-muted-foreground tabular-nums", slot.bypass && "opacity-60")}>{plugin ?? FxSlotSummary.detail(slot)}</span>;
}
