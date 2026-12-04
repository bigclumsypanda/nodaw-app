export interface WelcomeTourReadySong
{
  readonly key: "song1" | "song2" | "song3";
  readonly sections: readonly { readonly bars: number; readonly tone: string }[];
}
