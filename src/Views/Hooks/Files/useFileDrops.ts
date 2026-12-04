import { useEffect, useEffectEvent, useState } from "react";
import { useTranslation } from "react-i18next";

import type { FileDropEvent } from "@/Application/Ports/Types/FileDropEvent";
import { FileDropTargets } from "@/Views/Models/Files/Models/FileDropTargets";
import type { FileDropTarget } from "@/Views/Models/Files/Types/FileDropTarget";
import { useNotifications } from "@/Views/Providers/Notifications/notifications-context";

import type { FileDropsInput } from "./Interfaces/FileDropsInput";

const COVER_EXTENSIONS = /\.(png|jpe?g|webp)$/iu;

export function useFileDrops({ bridge, service, attach, library, board, cover }: FileDropsInput): FileDropTarget | null
{
  const { t } = useTranslation("home");
  const { notify } = useNotifications();
  const [target, setTarget] = useState<FileDropTarget | null>(null);

  const drop = async (paths: readonly string[], to: FileDropTarget, section: string | null): Promise<void> => {
    if (to === "library") {
      for (const path of paths) {
        await library(path);
      }

      return;
    }

    if (to === "cover") {
      const pictures = paths.filter((path) => COVER_EXTENSIONS.test(path)).slice(0, 1);

      if (pictures.length === 0) {
        notify(t("songMetadata.cover.dropNotPicture"), { tone: "error" });
      } else {
        cover(pictures);
      }

      return;
    }

    const result = await service.addDropped(paths);

    if (result.rejected.length > 0) {
      notify(t("files.rejected", { reasons: result.rejected.join("; ") }), { tone: "error" });
    }

    if (to === "board" && result.added.length > 0) {
      board(result.added, section);
    }

    if (to === "chat" && result.added.length > 0) {
      await attach(await Promise.all(result.added.map(async (file) => new File([(await service.read(file)).slice().buffer], file.name, { type: file.mediaType }))));
    }
  };

  const onEvent = useEffectEvent((event: FileDropEvent): void => {
    if (event.type === "leave") {
      setTarget(null);

      return;
    }

    const at = FileDropTargets.at(event.position);

    if (event.type === "over") {
      setTarget(at);

      return;
    }

    setTarget(null);

    if (at !== null) {
      drop(event.paths, at, at === "board" ? FileDropTargets.section(event.position) : null).catch((error: unknown) =>
        notify(error instanceof Error ? error.message : String(error), { tone: "error" })
      );
    }
  });

  useEffect(() => {
    const listen = bridge.listenForFileDrops?.bind(bridge);

    if (listen === undefined) {
      return;
    }

    let live = true;
    let stop: (() => void) | null = null;

    void listen((event) => onEvent(event)).then((unlisten) => {
      if (live) {
        stop = unlisten;
      } else {
        unlisten();
      }
    });

    return () => {
      live = false;
      stop?.();
    };
  }, [bridge]);

  return target;
}
