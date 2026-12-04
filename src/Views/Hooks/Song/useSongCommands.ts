import { useMemo } from "react";
import { useTranslation } from "react-i18next";

import type { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import { ProjectSongs } from "@/Domain/Project/Models/ProjectSongs";
import { SONG_DELETED_NOTICE_MS } from "@/Views/Models/Song/Config/SongCommandsConfig";
import type { SongCommands } from "@/Views/Models/Song/Interfaces/SongCommands";
import { useNotifications } from "@/Views/Providers/Notifications/notifications-context";

export function useSongCommands(files: ProjectFileService): SongCommands
{
  const { t } = useTranslation("home");
  const { notify } = useNotifications();

  return useMemo(() => {
    const message = (error: unknown): string => (error instanceof Error ? error.message : String(error));

    const run = (action: () => void): void => {
      try {
        action();
      } catch (error) {
        notify(message(error), { tone: "error" });
      }
    };

    return {
      activate: (id) => run(() => files.activateSong(id)),
      step: (direction) =>
        run(() => {
          const songs = files.get().songs;
          const index = songs.findIndex((song) => song.id === files.activeSong().id);
          const next = songs[(index + direction + songs.length) % songs.length];

          if (next !== undefined) {
            files.activateSong(next.id);
          }
        }),
      create: () => run(() => files.songs.create()),
      fromTake: (name, score) => {
        try {
          files.songs.create(ProjectSongs.uniqueName(files.get(), name), score);

          return true;
        } catch (error) {
          notify(message(error), { tone: "error" });

          return false;
        }
      },
      duplicate: (id) => run(() => files.songs.duplicate(id)),
      rename: (id, name) => {
        try {
          files.songs.rename(id, name);

          return null;
        } catch (error) {
          return message(error);
        }
      },
      remove: (id) =>
        run(() => {
          const name = ProjectSongs.find(files.get(), id)?.name ?? id;

          files.songs.remove(id);
          notify(t("songs.deleted", { name }), { tone: "info", durationMs: SONG_DELETED_NOTICE_MS, action: { label: t("shell.undo"), onClick: () => files.undo() } });
        }),
      move: (from, to) => run(() => files.songs.move(from, to)),
    };
  }, [files, notify, t]);
}
