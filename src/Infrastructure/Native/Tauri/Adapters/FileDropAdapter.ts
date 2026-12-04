import { getCurrentWebview } from "@tauri-apps/api/webview";

import type { FileDropPosition } from "@/Application/Ports/Interfaces/FileDropPosition";
import type { FileDropListener } from "@/Application/Ports/Types/FileDropListener";

export class FileDropAdapter
{
  static create(): { readonly listenForFileDrops: (listener: FileDropListener) => Promise<() => void> }
  {
    return {
      listenForFileDrops: (listener) =>
        getCurrentWebview().onDragDropEvent(({ payload }) => {
          switch (payload.type) {
            case "enter":
            case "over":
              listener({ type: "over", position: FileDropAdapter.css(payload.position) });

              return;

            case "drop":
              listener({ type: "drop", paths: payload.paths, position: FileDropAdapter.css(payload.position) });

              return;

            case "leave":
              listener({ type: "leave" });

              return;
          }
        }),
    };
  }

  // Tauri reports physical pixels; the page hit-tests in CSS pixels.
  private static css(position: { readonly x: number; readonly y: number }): FileDropPosition
  {
    const scale = window.devicePixelRatio || 1;

    return { x: position.x / scale, y: position.y / scale };
  }
}
