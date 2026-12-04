export interface DemoClipControls
{
  readonly playing: string | null;
  readonly play: (id: string) => void;
  readonly stop: () => void;
}
