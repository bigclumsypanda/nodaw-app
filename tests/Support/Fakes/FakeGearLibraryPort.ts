import type { GearEntry, GearLibraryPort, GearScan } from "@/Application/Ports/Interfaces/GearLibraryPort";
import { Base64Bytes } from "@/Shared/Lib/Models/Base64Bytes";

export class FakeGearLibraryPort implements GearLibraryPort
{
  readonly scanned: string[][] = [];
  picked: GearEntry[] = [];
  folder: string | null = null;
  readonly granted: string[] = [];

  readonly files: Readonly<Record<string, readonly GearEntry[]>>;
  readonly bytes: Readonly<Record<string, Uint8Array>>;

  constructor(files: Readonly<Record<string, readonly GearEntry[]>>, bytes: Readonly<Record<string, Uint8Array>> = {})
  {
    this.files = files;
    this.bytes = bytes;
  }

  scanGear(folders: readonly string[]): Promise<GearScan>
  {
    this.scanned.push([...folders]);

    return Promise.resolve({ entries: folders.flatMap((folder) => this.files[folder] ?? []), refused: [] });
  }

  pickGearFiles(): Promise<GearScan>
  {
    return Promise.resolve({ entries: this.picked, refused: [] });
  }

  pickGearFolder(): Promise<string | null>
  {
    return Promise.resolve(this.folder);
  }

  grantGearFolder(path: string): Promise<string>
  {
    this.granted.push(path);

    return Promise.resolve(path);
  }

  gearDefaultFolder(): Promise<string>
  {
    return Promise.resolve("/docs/NoDAW/Amps");
  }

  openGearFolder(): Promise<void>
  {
    return Promise.resolve();
  }

  readGear(path: string): Promise<string>
  {
    const bytes = this.bytes[path];

    return bytes === undefined ? Promise.reject(new Error(`unreadable ${path}`)) : Promise.resolve(Base64Bytes.encode(bytes));
  }
}
