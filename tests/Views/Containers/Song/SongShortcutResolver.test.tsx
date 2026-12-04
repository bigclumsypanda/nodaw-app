import { describe, expect, it } from "vitest";

import { SongShortcutResolver } from "@/Views/Models/Song/Models/SongShortcutResolver";
import type { SongShortcutAction } from "@/Views/Models/Song/Types/SongShortcutAction";

function resolve(key: string, init: KeyboardEventInit = {}): SongShortcutAction | null
{
  return SongShortcutResolver.resolve(new KeyboardEvent("keydown", { key, cancelable: true, ...init }));
}

describe("SongShortcutResolver", () => {
  it("maps the P-7 board keys", () => {
    expect(resolve(" ")).toEqual({ kind: "togglePlay" });
    expect(resolve("l")).toEqual({ kind: "toggleLoop" });
    expect(resolve("L")).toEqual({ kind: "toggleLoop" });
    expect(resolve("ArrowLeft")).toEqual({ kind: "jump", direction: -1 });
    expect(resolve("ArrowRight")).toEqual({ kind: "jump", direction: 1 });
    expect(resolve("m")).toEqual({ kind: "toggleMute" });
    expect(resolve("S")).toEqual({ kind: "toggleSolo" });
    expect(resolve("Escape")).toEqual({ kind: "clearSelection" });
    expect(resolve("Delete")).toEqual({ kind: "deleteClip" });
    expect(resolve("Backspace")).toEqual({ kind: "deleteClip" });
    expect(resolve("x")).toBeNull();
    expect(resolve("3")).toEqual({ kind: "audio", command: "fade" });
    expect(resolve("E")).toEqual({ kind: "audio", command: "split" });
    expect(resolve("0")).toEqual({ kind: "audio", command: "mute" });
  });

  it("leaves typing and modifier combinations to their owners", () => {
    expect(resolve(" ", { ctrlKey: true })).toBeNull();

    const textarea = document.createElement("textarea");
    const typed = new KeyboardEvent("keydown", { key: " ", bubbles: true });

    document.body.appendChild(textarea);
    textarea.dispatchEvent(typed);
    expect(SongShortcutResolver.resolve(typed)).toBeNull();
    textarea.remove();

    const prevented = new KeyboardEvent("keydown", { key: " ", cancelable: true });

    prevented.preventDefault();
    expect(SongShortcutResolver.resolve(prevented)).toBeNull();
  });
});
