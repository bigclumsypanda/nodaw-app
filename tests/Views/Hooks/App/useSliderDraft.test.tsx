import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useSliderDraft } from "@/Views/Hooks/App/useSliderDraft";

describe("useSliderDraft", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame"] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("previews the drag once per frame, commits once and takes a drag released in place back", () => {
    const commit = vi.fn();
    const preview = vi.fn();
    const { result } = renderHook(() => useSliderDraft(0, commit, preview));

    act(() => {
      result.current.sliderProps.onValueChange([-1]);
      result.current.sliderProps.onValueChange([-2]);
    });

    act(() => {
      vi.advanceTimersToNextFrame();
    });

    expect(preview.mock.calls).toEqual([[-2]]);

    act(() => result.current.sliderProps.onValueCommit([-2]));
    expect(commit).toHaveBeenCalledWith(-2);

    act(() => {
      result.current.sliderProps.onValueChange([3]);
      result.current.sliderProps.onValueCommit([0]);
    });

    act(() => {
      vi.advanceTimersToNextFrame();
    });

    expect(preview.mock.calls).toEqual([[-2], [null]]);
  });
});
