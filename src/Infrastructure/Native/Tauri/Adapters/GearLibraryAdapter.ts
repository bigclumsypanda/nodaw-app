import { invoke } from "@tauri-apps/api/core";

import { NativeErrorMapper } from "@/Application/Errors/NativeErrorMapper";
import type { GearLibraryPort, GearScan } from "@/Application/Ports/Interfaces/GearLibraryPort";

export class GearLibraryAdapter
{
  static create(): GearLibraryPort
  {
    return {
      scanGear: (folders): Promise<GearScan> => GearLibraryAdapter.call<GearScan>("gear.scan", { request: { folders } }),
      pickGearFiles: (): Promise<GearScan> => GearLibraryAdapter.call<GearScan>("gear.pick_files"),
      pickGearFolder: (): Promise<string | null> => GearLibraryAdapter.call<string | null>("gear.pick_folder"),
      grantGearFolder: (path): Promise<string> => GearLibraryAdapter.call<string>("gear.grant_folder", { request: { path } }),
      gearDefaultFolder: (): Promise<string> => GearLibraryAdapter.call<string>("gear.default_folder"),
      openGearFolder: (): Promise<void> => GearLibraryAdapter.call<void>("gear.open_folder"),
      readGear: (path): Promise<string> => GearLibraryAdapter.call<string>("gear.read", { request: { path } }),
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
