import type { PluginManagerRow } from "@/Application/Plugins/Interfaces/PluginManagerRow";

import type { PluginListFilter } from "../Types/PluginListFilter";

export const PLUGIN_LIST_FILTERS: readonly PluginListFilter[] = ["all", "instrument", "effect", "issues", "off"];

export const PLUGIN_LIST_FILTER_RULES = {
  all: () => true,
  instrument: (row) => row.kind === "instrument",
  effect: (row) => row.kind === "effect" || row.kind === "noteEffect",
  issues: (row) => row.status === "blocked" || row.status === "failed",
  off: (row) => row.status === "disabled",
} satisfies Record<PluginListFilter, (row: PluginManagerRow) => boolean>;
