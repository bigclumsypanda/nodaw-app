import type { PluginInstallPort } from "@/Application/Ports/Interfaces/PluginInstallPort";

import type { MockNativeBridge } from "../Models/MockNativeBridge";

export const pluginInstallMockMethods: ThisType<MockNativeBridge> & PluginInstallPort = {
  pluginInstallCatalog(this: MockNativeBridge)
  {
    this.calls.push("pluginInstallCatalog");

    return Promise.resolve({ entries: [], files: [], folder: "" });
  },

  installPlugin(this: MockNativeBridge)
  {
    return Promise.reject(new Error("dev:web installs no plugins"));
  },

  cancelPluginInstall(this: MockNativeBridge)
  {
    return Promise.resolve();
  },

  uninstallPlugin(this: MockNativeBridge)
  {
    return Promise.resolve();
  },

  installPluginFile(this: MockNativeBridge)
  {
    return Promise.resolve(null);
  },

  listenForPluginInstallProgress(this: MockNativeBridge)
  {
    return Promise.resolve(() => undefined);
  },
};
