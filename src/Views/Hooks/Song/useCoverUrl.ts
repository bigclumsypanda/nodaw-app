import { useEffect, useState } from "react";

import type { CoverThumbnailUrl } from "@/Views/Models/Song/Interfaces/CoverThumbnailUrl";
import { useSongMetadata } from "@/Views/Providers/SongMetadata/song-metadata-context";

export function useCoverUrl(sha256: string | null, edge: number): CoverThumbnailUrl | null
{
  const thumbnails = useSongMetadata()?.thumbnails ?? null;
  const [made, setMade] = useState<{ readonly key: string; readonly thumbnail: CoverThumbnailUrl | null } | null>(null);
  const key = sha256 === null ? null : `${sha256}@${edge}`;
  const known = sha256 === null ? undefined : thumbnails?.peek(sha256, edge);

  useEffect(() => {
    if (sha256 === null || thumbnails === null || known !== undefined) {
      return undefined;
    }

    let live = true;

    thumbnails.get(sha256, edge).then((thumbnail) => live && setMade({ key: `${sha256}@${edge}`, thumbnail }), () => live && setMade({ key: `${sha256}@${edge}`, thumbnail: null }));

    return () => {
      live = false;
    };
  }, [edge, known, sha256, thumbnails]);

  if (key === null) {
    return null;
  }

  return known ?? (made?.key === key ? made.thumbnail : null);
}
