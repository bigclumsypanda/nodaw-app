import type { TrackChainView } from "../Types/TrackChainView";

export interface SoundChainRowProps
{
  readonly view: TrackChainView;
  readonly onChange: (chain: string | null) => void;
}
