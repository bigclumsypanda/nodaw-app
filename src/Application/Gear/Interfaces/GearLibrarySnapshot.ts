import type { GearItem } from "./GearItem";

export interface GearLibrarySnapshot
{
  readonly defaultFolder: string;
  readonly folders: readonly string[];
  readonly items: readonly GearItem[];
  readonly refused: readonly { readonly path: string; readonly reason: string }[];
  readonly scanning: boolean;
  readonly error: string | null;
}
