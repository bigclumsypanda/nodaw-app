// @vitest-environment jsdom
import { beforeAll, describe, expect, it } from "vitest";

import { NativeContextMenuGuard } from "@/Views/Lib/ContextMenu/NativeContextMenuGuard";

function rightClick(target: HTMLElement): boolean
{
  const event = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
  target.dispatchEvent(event);

  return event.defaultPrevented;
}

describe("NativeContextMenuGuard", () => {
  beforeAll(() => NativeContextMenuGuard.install());

  it("suppresses the browser menu over ordinary chrome", () => {
    const panel = document.createElement("div");
    document.body.append(panel);

    expect(rightClick(panel)).toBe(true);
  });

  it("suppresses the browser menu over editable fields too", () => {
    const input = document.createElement("input");
    const textarea = document.createElement("textarea");
    const editable = document.createElement("div");
    editable.contentEditable = "true";
    document.body.append(input, textarea, editable);

    expect(rightClick(input)).toBe(true);
    expect(rightClick(textarea)).toBe(true);
    expect(rightClick(editable)).toBe(true);
  });

  it("installs one listener however often it is called", () => {
    NativeContextMenuGuard.install();
    NativeContextMenuGuard.install();
    const panel = document.createElement("div");
    document.body.append(panel);

    expect(rightClick(panel)).toBe(true);
  });
});
