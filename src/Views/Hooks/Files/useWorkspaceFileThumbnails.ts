import { useEffect, useRef, useState } from "react";

import type { WorkspaceFile } from "@/Domain/Project/Interfaces/WorkspaceFile";
import { WorkspaceFiles } from "@/Domain/Project/Models/WorkspaceFiles";

import type { WorkspaceFileThumbnails } from "./Interfaces/WorkspaceFileThumbnails";

export function useWorkspaceFileThumbnails(files: readonly WorkspaceFile[], read: (file: WorkspaceFile) => Promise<Uint8Array>): WorkspaceFileThumbnails
{
  const [thumbnails, setThumbnails] = useState<WorkspaceFileThumbnails>(new Map());
  const requested = useRef(new Set<string>());
  const urls = useRef(new Set<string>());
  const mounted = useRef(true);

  useEffect(() => {
    for (const file of files) {
      if (!WorkspaceFiles.isImage(file) || requested.current.has(file.sha256)) {
        continue;
      }

      requested.current.add(file.sha256);

      void read(file).then((bytes) => {
        if (!mounted.current) {
          return;
        }

        const url = URL.createObjectURL(new Blob([bytes.slice().buffer], { type: file.mediaType }));

        urls.current.add(url);
        setThumbnails((current) => new Map(current).set(file.sha256, url));
      }, () => {
        if (mounted.current) {
          setThumbnails((current) => new Map(current).set(file.sha256, null));
        }
      });
    }
  }, [files, read]);

  useEffect(() => {
    const held = urls.current;

    mounted.current = true;

    return () => {
      mounted.current = false;

      for (const url of held) {
        URL.revokeObjectURL(url);
      }
    };
  }, []);

  return thumbnails;
}
