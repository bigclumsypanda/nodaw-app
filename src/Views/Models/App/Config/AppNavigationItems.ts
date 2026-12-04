import { AudioLines, Bot, FolderOpen, LayoutGrid, Library, ListMusic, Plug, Puzzle, Settings, Sparkles, WandSparkles, Zap } from "lucide-react";

import type { AppNavigationItem } from "../Interfaces/AppNavigationItem";

export const APP_NAVIGATION_PRIMARY: readonly AppNavigationItem[] = [
  { view: "songs", icon: ListMusic },
  { view: "song", icon: AudioLines },
  { view: "files", icon: FolderOpen },
  { view: "effects", icon: Zap },
  { view: "agent", icon: Bot },
];

export const APP_NAVIGATION_HOME: readonly AppNavigationItem[] = [
  { view: "home", icon: LayoutGrid },
  { view: "library", icon: Bot },
];

export const APP_NAVIGATION_SECONDARY: readonly AppNavigationItem[] = [
  { view: "providers", icon: Sparkles },
  { view: "mcp", icon: Plug },
  { view: "studio", icon: WandSparkles },
  { view: "content", icon: Library },
  { view: "plugins", icon: Puzzle },
  { view: "settings", icon: Settings },
];
