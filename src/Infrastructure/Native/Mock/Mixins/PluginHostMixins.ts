import type { PluginHostPort } from "@/Application/Ports/Interfaces/PluginHostPort";

import type { MockNativeBridge } from "../Models/MockNativeBridge";

export const pluginHostMockMethods: ThisType<MockNativeBridge> & PluginHostPort = {
  registerPluginStates(this: MockNativeBridge)
  {
    this.calls.push("registerPluginStates");

    return Promise.resolve();
  },

  capturePluginSound(this: MockNativeBridge)
  {
    this.calls.push("capturePluginSound");

    return Promise.reject(new Error("plugins are not hosted in dev:web"));
  },

  freezeTrack(this: MockNativeBridge)
  {
    this.calls.push("freezeTrack");

    return Promise.reject(new Error("plugins are not hosted in dev:web"));
  },

  pluginScanReports(this: MockNativeBridge)
  {
    this.calls.push("pluginScanReports");

    return Promise.resolve([]);
  },

  describePluginSound(this: MockNativeBridge)
  {
    this.calls.push("describePluginSound");

    return Promise.reject(new Error("plugins are not hosted in dev:web"));
  },

  describePluginEffect(this: MockNativeBridge)
  {
    this.calls.push("describePluginEffect");

    return Promise.reject(new Error("plugins are not hosted in dev:web"));
  },

  cancelPluginMeasure(this: MockNativeBridge)
  {
    this.calls.push("cancelPluginMeasure");

    return Promise.resolve();
  },

  pluginMacroAudibility(this: MockNativeBridge)
  {
    this.calls.push("pluginMacroAudibility");

    return Promise.reject(new Error("plugins are not hosted in dev:web"));
  },

  pluginLocations(this: MockNativeBridge)
  {
    this.calls.push("pluginLocations");

    return Promise.resolve([]);
  },

  pickPluginFolder(this: MockNativeBridge)
  {
    this.calls.push("pickPluginFolder");

    return Promise.resolve(null);
  },

  pluginFolders(this: MockNativeBridge)
  {
    this.calls.push("pluginFolders");

    return Promise.resolve([]);
  },

  grantAssistantPluginFolder(this: MockNativeBridge, path: string)
  {
    this.calls.push("grantAssistantPluginFolder");

    return Promise.reject(new Error(`Plugin folders need the desktop app (${path}).`));
  },

  removePluginFolder(this: MockNativeBridge)
  {
    this.calls.push("removePluginFolder");

    return Promise.resolve();
  },

  retryBlockedPlugin(this: MockNativeBridge)
  {
    this.calls.push("retryBlockedPlugin");

    return Promise.resolve();
  },

  openPluginEditor(this: MockNativeBridge)
  {
    this.calls.push("openPluginEditor");

    return Promise.reject(new Error("plugins are not hosted in dev:web"));
  },

  closePluginEditor(this: MockNativeBridge)
  {
    this.calls.push("closePluginEditor");

    return Promise.resolve();
  },

  capturePluginLive(this: MockNativeBridge)
  {
    this.calls.push("capturePluginLive");

    return Promise.reject(new Error("plugins are not hosted in dev:web"));
  },

  reloadPlugin(this: MockNativeBridge)
  {
    this.calls.push("reloadPlugin");

    return Promise.resolve();
  },

  setPluginSettle(this: MockNativeBridge)
  {
    this.calls.push("setPluginSettle");

    return Promise.resolve();
  },

  pluginKeyswitches(this: MockNativeBridge)
  {
    this.calls.push("pluginKeyswitches");

    return Promise.resolve([]);
  },

  keepLibraryState(this: MockNativeBridge)
  {
    this.calls.push("keepLibraryState");

    return Promise.reject(new Error("plugins are not hosted in dev:web"));
  },

  loadLibraryState(this: MockNativeBridge)
  {
    this.calls.push("loadLibraryState");

    return Promise.reject(new Error("plugins are not hosted in dev:web"));
  },

  pruneLibraryStates(this: MockNativeBridge)
  {
    this.calls.push("pruneLibraryStates");

    return Promise.resolve();
  },

  snapshotPluginLive(this: MockNativeBridge)
  {
    this.calls.push("snapshotPluginLive");

    return Promise.reject(new Error("plugins are not hosted in dev:web"));
  },

  pickSfzLibrary(this: MockNativeBridge)
  {
    this.calls.push("pickSfzLibrary");

    return Promise.resolve(null);
  },

  addSfzLibrary(this: MockNativeBridge)
  {
    this.calls.push("addSfzLibrary");

    return Promise.reject(new Error("plugins are not hosted in dev:web"));
  },

  listenForPluginEvents(this: MockNativeBridge)
  {
    this.calls.push("listenForPluginEvents");

    return Promise.resolve(() => undefined);
  },
};
