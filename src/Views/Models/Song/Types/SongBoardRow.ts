import type { FxSlotDef } from "@/Domain/Music/Score/Types/ScoreAst";

import type { SongBoardCell } from "./SongBoardCell";

export interface SongBoardRow
{
  readonly id: string;
  readonly name: string;
  readonly role: string;
  readonly sound: string;
  readonly take: { readonly label: string; readonly stem: string } | null;
  readonly layer: boolean;
  readonly parent: string | null;
  readonly level: number | null;
  readonly mixLevel: number;
  readonly mixPan: number;
  readonly gear: string | null;
  readonly effects: readonly FxSlotDef[];
  readonly macroCount: number;
  readonly cells: readonly SongBoardCell[];
}
