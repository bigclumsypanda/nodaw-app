import type { ContentPackGear, ContentPackInstrument, ContentPackModel, ContentPackSummary } from "@/Application/Ports/Interfaces/ContentPort";

export interface InstalledPackManifest
{
  readonly id: string;
  readonly name: string;
  readonly version: string;
  readonly revision?: string;
  readonly license: ContentPackSummary["license"];
  readonly files: readonly { readonly path: string; readonly bytes: number }[];
  readonly instruments?: readonly (Omit<ContentPackInstrument, "gainDb"> & { readonly gainDb?: number })[];
  readonly models?: readonly ContentPackModel[];
  readonly gear?: readonly ContentPackGear[];
}
