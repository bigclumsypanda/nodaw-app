import { AudioWaveform, type LucideIcon, Package, Sparkles } from "lucide-react";

export const SOUND_EFFECT_ICONS = {
  pack: Package,
  generated: Sparkles,
  recipe: AudioWaveform,
} satisfies Record<string, LucideIcon>;
