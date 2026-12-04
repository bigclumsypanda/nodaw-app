import type { FileDropPosition } from "@/Application/Ports/Interfaces/FileDropPosition";

import type { FileDropTarget } from "../Types/FileDropTarget";

export class FileDropTargets
{
  static at(position: FileDropPosition): FileDropTarget | null
  {
    return FileDropTargets.of(document.elementFromPoint(position.x, position.y));
  }

  static of(element: EventTarget | null): FileDropTarget | null
  {
    const marked = element instanceof Element ? element.closest("[data-file-drop]")?.getAttribute("data-file-drop") : null;

    return marked === "files" || marked === "chat" || marked === "library" || marked === "board" || marked === "cover" ? marked : null;
  }

  static section(position: FileDropPosition): string | null
  {
    const element = document.elementFromPoint(position.x, position.y);

    return element instanceof Element ? (element.closest("[data-board-section]")?.getAttribute("data-board-section") ?? null) : null;
  }
}
