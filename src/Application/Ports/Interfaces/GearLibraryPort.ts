import type { AmpInfo } from "@/Application/Audio/Types/AmpInfo";
import type { CabInfo } from "@/Application/Audio/Types/CabInfo";

export interface GearEntry
{
  readonly kind: "amp" | "cab";
  readonly path: string;
  readonly name: string;
  readonly folder: string;
  readonly bytes: number;
  readonly sha256: string;
  readonly amp?: AmpInfo;
  readonly cab?: CabInfo;
}

export interface GearScan
{
  readonly entries: readonly GearEntry[];
  readonly refused: readonly { readonly path: string; readonly reason: string }[];
}

export interface GearLibraryPort
{
  scanGear(folders: readonly string[]): Promise<GearScan>;
  pickGearFiles(): Promise<GearScan>;
  pickGearFolder(): Promise<string | null>;
  grantGearFolder(path: string): Promise<string>;
  gearDefaultFolder(): Promise<string>;
  openGearFolder(): Promise<void>;
  readGear(path: string): Promise<string>;
}
