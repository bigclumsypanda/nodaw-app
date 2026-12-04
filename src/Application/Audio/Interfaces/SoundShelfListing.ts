import type { SoundShelfEntry } from "./SoundShelfEntry";
import type { SoundShelfItem } from "./SoundShelfItem";

export type SoundShelfListing = { readonly kind: "shelves"; readonly path: string; readonly title: string; readonly shelves: readonly SoundShelfEntry[] } | {
  readonly kind: "sounds";
  readonly path: string;
  readonly title: string;
  readonly total: number;
  readonly offset: number;
  readonly sounds: readonly SoundShelfItem[];
  readonly next: number | null;
};
