import { describe, expect, it } from "vitest";

import { SongBoardAudioCarry } from "@/Views/Models/Song/Models/SongBoardAudioCarry";
import type { SongAudioClip } from "@/Views/Models/Song/Types/SongAudioClip";
import type { SongBoardCell } from "@/Views/Models/Song/Types/SongBoardCell";
import type { SongBoardColumn } from "@/Views/Models/Song/Types/SongBoardColumn";

function column(index: number, bars: number): SongBoardColumn
{
  return { index, section: `S${index}`, occurrence: 1, variant: null, label: `S${index}`, bars, variants: [null], overriddenVariants: [], keyOverride: null, tempoOverride: null, meterOverride: null };
}

const CLIP: SongAudioClip = {
  file: "f1",
  take: { take: "B", stem: "vocals" },
  from: 1,
  bars: 4,
  offset: null,
  songBars: 4,
  at: 1,
  beat: 1,
  beats: 4,
  gain: 0,
  fadeIn: 10,
  fadeOut: 10,
  muted: false,
  sectionBars: 4,
  placed: null,
};

function cell(audio: Partial<SongAudioClip> | null): SongBoardCell
{
  const clip = audio === null ? null : { ...CLIP, ...audio };

  return { kind: clip === null ? "empty" : "audio", override: false, frozen: false, notes: [], audio: clip, piece: null, selection: { track: "vox", section: "S", occurrence: null, variant: null } };
}

describe("SongBoardAudioCarry", () => {
  it("shows a clip longer than its section on the following cells until the next clip", () => {
    const columns = [column(0, 4), column(1, 8), column(2, 8), column(3, 4)];
    const pieces = SongBoardAudioCarry.apply([cell({ bars: 14, songBars: 14, at: 2 }), cell(null), cell(null), cell(null)], columns).map((entry) => entry.piece);

    expect(pieces.map((piece) => piece?.bars ?? 0)).toEqual([3, 8, 3, 0]);
    expect(pieces.map((piece) => piece?.before ?? null)).toEqual([0, 3, 11, null]);
    expect(pieces.map((piece) => [piece?.continued, piece?.continues])).toEqual([[false, true], [true, true], [true, false], [undefined, undefined]]);
    expect(pieces[2]?.column).toBe(columns[0]);
  });

  it("carries a file played to its end until the song's end, and stops at a cell with its own clip", () => {
    const columns = [column(0, 4), column(1, 4), column(2, 4)];
    const toTheEnd = cell({ offset: 0, songBars: null });

    const bars = (cells: SongBoardCell[]): Array<number | null> => SongBoardAudioCarry.apply(cells, columns).map((entry) => (entry.piece?.continued === true ? entry.piece.bars : null));

    expect(bars([toTheEnd, cell(null), cell(null)])).toEqual([null, 4, 4]);
    expect(bars([toTheEnd, cell({}), cell(null)])).toEqual([null, null, null]);
    expect(SongBoardAudioCarry.apply([toTheEnd, cell(null)], columns.slice(0, 2))[1]?.piece?.continues).toBe(false);
  });

  it("counts each piece's seconds in its own section's tempo and meter", () => {
    const columns = [column(0, 4), column(1, 4)];
    const placed = { bars: 4, tempo: 120, meterNum: 4, meterDen: 4, keyTonic: "C", keyMode: "major", params: {}, following: [{ section: "S1", bars: 4, tempo: 60, meterNum: 3, meterDen: 4 }] };
    const pieces = SongBoardAudioCarry.apply([cell({ bars: 6, songBars: 6, at: 1, placed }), cell(null)], columns).map((entry) => entry.piece?.seconds);

    expect(pieces).toEqual([{ start: 0, end: 8 }, { start: 8, end: 14 }]);
  });

  it("says where a clip plays on under the next clip, and marks a clip that starts past its section's end", () => {
    const columns = [column(0, 4), column(1, 4)];
    const late = SongBoardAudioCarry.apply([cell({ beat: 3 }), cell({})], columns).map((entry) => entry.piece);

    expect(late.map((piece) => [piece?.bars, piece?.overhangs])).toEqual([[3.5, true], [4, false]]);

    const past = SongBoardAudioCarry.apply([cell({ at: 6, bars: 2, songBars: 2 }), cell(null)], columns).map((entry) => entry.piece);

    expect(past[0]).toMatchObject({ refused: true, start: 3, bars: 1, continues: false });
    expect(past[1]).toBeNull();
  });
});
