import { fireEvent, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { SongShortcutHandlers } from "@/Views/Hooks/Song/Interfaces/SongShortcutHandlers";
import { useSongShortcuts } from "@/Views/Hooks/Song/useSongShortcuts";

function handlers(): SongShortcutHandlers
{
  return {
    onTogglePlay: vi.fn(),
    onToggleLoop: vi.fn(),
    onJump: vi.fn(),
    onToggleMute: vi.fn(),
    onToggleSolo: vi.fn(),
    onClearSelection: vi.fn(),
    onDeleteClip: vi.fn(),
  };
}

describe("useSongShortcuts", () => {
  it("dispatches window keydowns to the latest handlers and cleans up", () => {
    const first = handlers();
    const second = handlers();
    const view = renderHook((current: SongShortcutHandlers) => useSongShortcuts(current), { initialProps: first });

    fireEvent.keyDown(window, { key: " " });
    expect(first.onTogglePlay).toHaveBeenCalledTimes(1);

    view.rerender(second);
    fireEvent.keyDown(window, { key: "m" });
    fireEvent.keyDown(window, { key: "ArrowRight" });
    fireEvent.keyDown(window, { key: "l" });
    fireEvent.keyDown(window, { key: "Escape" });
    fireEvent.keyDown(window, { key: "Delete" });
    expect(second.onToggleMute).toHaveBeenCalledTimes(1);
    expect(second.onJump).toHaveBeenCalledWith(1);
    expect(second.onToggleLoop).toHaveBeenCalledTimes(1);
    expect(second.onClearSelection).toHaveBeenCalledTimes(1);
    expect(second.onDeleteClip).toHaveBeenCalledTimes(1);
    expect(first.onTogglePlay).toHaveBeenCalledTimes(1);

    const audio = vi.fn(() => true);

    view.rerender({ ...second, onAudio: audio });
    fireEvent.keyDown(window, { key: "2" });
    expect(audio).toHaveBeenCalledWith("slip");
    view.rerender({ ...second, onAudio: () => false });
    expect(fireEvent.keyDown(window, { key: "2" })).toBe(true);

    view.unmount();
    fireEvent.keyDown(window, { key: " " });
    expect(second.onTogglePlay).not.toHaveBeenCalled();
  });
});
