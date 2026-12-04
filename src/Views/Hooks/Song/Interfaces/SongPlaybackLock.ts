export interface SongPlaybackLock
{
  readonly variantAuditioned: () => void;
  readonly variantKept: () => void;
}
