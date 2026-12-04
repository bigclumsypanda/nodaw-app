import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

import { NativeErrorMapper } from "@/Application/Errors/NativeErrorMapper";
import type { InstalledPluginRecord } from "@/Application/Ports/Interfaces/InstalledPluginRecord";
import type { PluginInstallPort } from "@/Application/Ports/Interfaces/PluginInstallPort";
import type { PluginInstallProgress } from "@/Application/Ports/Interfaces/PluginInstallProgress";

import { PLUGIN_INSTALL_PROGRESS_EVENT } from "../Config/PluginHostConfig";

export class PluginInstallAdapter
{
  static create(): PluginInstallPort
  {
    return {
      pluginInstallCatalog: () => PluginInstallAdapter.call("plugins.install_catalog"),
      installPlugin: (id, acceptedTerms) => PluginInstallAdapter.call<InstalledPluginRecord>("plugins.install", { request: { id, acceptedTerms } }),
      cancelPluginInstall: (id) => PluginInstallAdapter.call<void>("plugins.cancel_install", { request: { id } }),
      uninstallPlugin: (id) => PluginInstallAdapter.call<void>("plugins.uninstall", { request: { id } }),
      installPluginFile: () => PluginInstallAdapter.call<InstalledPluginRecord | null>("plugins.install_file"),
      listenForPluginInstallProgress: (listener) => listen<PluginInstallProgress>(PLUGIN_INSTALL_PROGRESS_EVENT, (event) => listener(event.payload)),
    };
  }

  private static async call<T>(command: string, arguments_?: Record<string, unknown>): Promise<T>
  {
    try {
      return await invoke<T>(command, arguments_);
    } catch (error) {
      throw NativeErrorMapper.fromPayload(error);
    }
  }
}
