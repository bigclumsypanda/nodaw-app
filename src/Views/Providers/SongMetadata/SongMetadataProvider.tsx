import { useCallback, useEffect, useMemo, useState } from "react";

import { DEFAULT_AUTHORSHIP_PREFERENCE } from "@/Application/Preferences/Config/AuthorshipPreferenceConfig";
import type { SongCredits } from "@/Domain/Project/Types/SongCredits";

import { CoverThumbnails } from "@/Views/Models/Song/Models/CoverThumbnails";
import { usePreferences } from "@/Views/Providers/Preferences/preferences-context";

import type { SongMetadataProviderProps } from "./Interfaces/SongMetadataProviderProps";
import { SongMetadataContext } from "./song-metadata-context";
import type { SongMetadataEditing } from "./Types/SongMetadataEditing";

export function SongMetadataProvider({ projectId, service, port, coverDrops, dropping, onShow, children }: SongMetadataProviderProps)
{
  const preferences = usePreferences();
  const [editing, setEditing] = useState<SongMetadataEditing>(null);
  const [authorship, setAuthorship] = useState<SongCredits>(DEFAULT_AUTHORSHIP_PREFERENCE.credits);
  const [cache, setCache] = useState(() => ({ projectId, thumbnails: new CoverThumbnails(port) }));

  if (cache.projectId !== projectId) {
    setCache({ projectId, thumbnails: new CoverThumbnails(port) });
    setEditing(null);
  }

  const thumbnails = cache.thumbnails;

  useEffect(() => () => thumbnails.dispose(), [thumbnails]);

  const reloadAuthorship = useCallback(() => {
    void preferences.getAuthorship().then((stored) => setAuthorship(stored.credits));
  }, [preferences]);

  useEffect(() => reloadAuthorship(), [editing, reloadAuthorship]);

  const value = useMemo(() => ({
    thumbnails,
    service,
    authorship,
    reloadAuthorship,
    coverDrops,
    dropping,
    editing,
    editSong: (id: string) => {
      setEditing({ song: id });
      onShow("songs");
    },
    editAlbum: () => {
      setEditing("album");
      onShow("songs");
    },
    close: () => setEditing(null),
    openSettings: () => {
      setEditing(null);
      onShow("settings");
    },
  }), [authorship, coverDrops, dropping, editing, onShow, reloadAuthorship, service, thumbnails]);

  return <SongMetadataContext.Provider value={value}>{children}</SongMetadataContext.Provider>;
}
