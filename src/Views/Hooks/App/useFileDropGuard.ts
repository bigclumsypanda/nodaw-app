import { useEffect } from "react";

import { DroppedFiles } from "@/Views/Models/Files/Models/DroppedFiles";
import { FileDropTargets } from "@/Views/Models/Files/Models/FileDropTargets";

// A drop must never make the webview open the file in place of the app; on Linux this answer decides if the OS allows it.
export function useFileDropGuard(): void
{
  useEffect(() => {
    const guard = (event: DragEvent): void => {
      const intoField = DroppedFiles.isTextField(event.target) && !DroppedFiles.carriesFiles(event.dataTransfer);

      if (event.defaultPrevented || intoField) {
        return;
      }

      event.preventDefault();

      if (event.dataTransfer !== null) {
        event.dataTransfer.dropEffect = FileDropTargets.of(event.target) === null ? "none" : "copy";
      }
    };

    window.addEventListener("dragover", guard);
    window.addEventListener("drop", guard);

    return () => {
      window.removeEventListener("dragover", guard);
      window.removeEventListener("drop", guard);
    };
  }, []);
}
