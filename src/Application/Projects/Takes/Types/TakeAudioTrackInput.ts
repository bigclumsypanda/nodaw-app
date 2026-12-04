export type TakeAudioTrackInput = {
  readonly stem: string;
  readonly section: string;
  readonly params: Readonly<Record<string, string | number>>;
};
