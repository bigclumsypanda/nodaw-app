import type { PluginServices } from "./PluginServices";

export type PluginToolServices = Pick<PluginServices, "catalog" | "index" | "host" | "library"> & Partial<Pick<PluginServices, "measuring" | "manager" | "installer" | "sfizz">>;
