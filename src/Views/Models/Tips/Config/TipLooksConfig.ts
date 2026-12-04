import { AudioWaveform, Crosshair, Download, Gauge, GraduationCap, ScrollText, Signpost, Wand2, Zap } from "lucide-react";
import type { LucideIcon } from "lucide-react";

import type { TipId } from "@/Application/Tips/Types/TipId";

export const TIP_LOOKS: Readonly<Record<TipId, { readonly icon: LucideIcon; readonly side: "top" | "right" | "bottom" | "left" }>> = {
  chatFocus: { icon: Crosshair, side: "left" },
  cpuLoad: { icon: Gauge, side: "top" },
  trackSound: { icon: AudioWaveform, side: "right" },
  trackEffects: { icon: Wand2, side: "right" },
  soundEffects: { icon: Zap, side: "right" },
  export: { icon: Download, side: "bottom" },
  projectInstructions: { icon: ScrollText, side: "right" },
  projectSkills: { icon: GraduationCap, side: "right" },
  welcomeTour: { icon: Signpost, side: "bottom" },
};
