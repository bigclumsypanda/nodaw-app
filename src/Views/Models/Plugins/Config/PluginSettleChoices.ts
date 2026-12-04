import type { PluginSettleSetting } from "@/Application/Ports/Interfaces/PluginSettleSetting";

export const PLUGIN_SETTLE_CHOICES: readonly (PluginSettleSetting | "auto")[] = ["auto", "off", 30, 60, 120, 300];
