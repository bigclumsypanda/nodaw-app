import { describe, expect, it } from "vitest";

import { FINE_DRAG_SCALE, FINE_DRAG_SHIFT_SCALE } from "@/Views/Lib/Drag/DragFocusConfig";
import { FineDrag } from "@/Views/Lib/Drag/FineDrag";

describe("FineDrag", () => {
  it("moves at the fine scale from the press, finer with Shift, without a jump when Shift changes", () => {
    const drag = new FineDrag({ clientX: 100, clientY: 50 });

    expect(drag.move({ clientX: 140, clientY: 50, shiftKey: false })).toEqual({ clientX: 100 + 40 * FINE_DRAG_SCALE, clientY: 50 });

    expect(drag.move({ clientX: 180, clientY: 30, shiftKey: true })).toEqual({
      clientX: 100 + 40 * FINE_DRAG_SCALE + 40 * FINE_DRAG_SHIFT_SCALE,
      clientY: 50 - 20 * FINE_DRAG_SHIFT_SCALE,
    });
  });
});
