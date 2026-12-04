import { ChevronsDown, Flame, type LucideIcon, Sun, Volume2, Waves } from "lucide-react";

export const INSPECTOR_QUICK_ASKS: readonly { readonly id: string; readonly icon: LucideIcon; readonly labelKey: string; readonly messageKey: string }[] = [
  { id: "warmer", icon: Flame, labelKey: "bootstrap.quickAskWarmer", messageKey: "bootstrap.quickAskWarmerMessage" },
  { id: "brighter", icon: Sun, labelKey: "bootstrap.quickAskBrighter", messageKey: "bootstrap.quickAskBrighterMessage" },
  { id: "further-back", icon: ChevronsDown, labelKey: "bootstrap.quickAskFurtherBack", messageKey: "bootstrap.quickAskFurtherBackMessage" },
  { id: "more-space", icon: Waves, labelKey: "bootstrap.quickAskMoreSpace", messageKey: "bootstrap.quickAskMoreSpaceMessage" },
  { id: "louder", icon: Volume2, labelKey: "bootstrap.quickAskLouder", messageKey: "bootstrap.quickAskLouderMessage" },
];
