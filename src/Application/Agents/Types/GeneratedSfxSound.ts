import type { MakeSfxSet } from "../Interfaces/MakeSfxSet";

export type GeneratedSfxSound = { readonly set: MakeSfxSet; readonly name: string; readonly text: string; readonly asset: string; readonly bytes: Uint8Array };
