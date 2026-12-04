export interface MixReferenceControls
{
  readonly pick: () => void;
  readonly remeasure: (() => void) | null;
  readonly toggle: (() => void) | null;
  readonly playing: boolean;
}
