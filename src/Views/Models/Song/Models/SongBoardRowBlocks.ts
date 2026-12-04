import type { SongBoardRow } from "../Types/SongBoardRow";
import type { SongBoardRowBlock } from "../Types/SongBoardRowBlock";

export class SongBoardRowBlocks
{
  static of(rows: readonly SongBoardRow[]): readonly SongBoardRowBlock[]
  {
    const blocks: Array<{ head: SongBoardRow; layers: SongBoardRow[] }> = [];

    for (const row of rows) {
      const last = blocks[blocks.length - 1];

      if (row.layer && last !== undefined && last.head.id === row.parent) {
        last.layers.push(row);

        continue;
      }

      blocks.push({ head: row, layers: [] });
    }

    return blocks;
  }
}
