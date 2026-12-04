import type { GearLibraryPort, GearScan } from "@/Application/Ports/Interfaces/GearLibraryPort";

import type { MockNativeBridge } from "../Models/MockNativeBridge";

const EMPTY: GearScan = { entries: [], refused: [] };

export const gearLibraryMockMethods: ThisType<MockNativeBridge> & GearLibraryPort = {
  scanGear(this: MockNativeBridge): Promise<GearScan>
  {
    this.calls.push("scanGear");

    return Promise.resolve(EMPTY);
  },

  pickGearFiles(this: MockNativeBridge): Promise<GearScan>
  {
    this.calls.push("pickGearFiles");

    return Promise.resolve(EMPTY);
  },

  pickGearFolder(this: MockNativeBridge): Promise<string | null>
  {
    this.calls.push("pickGearFolder");

    return Promise.resolve(null);
  },

  grantGearFolder(this: MockNativeBridge, path: string): Promise<string>
  {
    this.calls.push("grantGearFolder");

    return Promise.resolve(path);
  },

  gearDefaultFolder(this: MockNativeBridge): Promise<string>
  {
    this.calls.push("gearDefaultFolder");

    return Promise.resolve("/home/user/Documents/NoDAW/Amps");
  },

  openGearFolder(this: MockNativeBridge): Promise<void>
  {
    this.calls.push("openGearFolder");

    return Promise.resolve();
  },

  readGear(this: MockNativeBridge): Promise<never>
  {
    this.calls.push("readGear");

    return Promise.reject(new Error("the amp and cabinet library is not available in dev:web"));
  },
};
