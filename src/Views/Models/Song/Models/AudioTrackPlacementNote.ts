export class AudioTrackPlacementNote
{
  static of(error: string, agent: boolean, translate: (key: string) => string): string
  {
    switch (error) {
      case "locked":
        return translate(agent ? "home:bootstrap.addAudioTrack.lockedAgent" : "home:bootstrap.addAudioTrack.lockedPlayback");
      case "no-section":
        return translate("home:bootstrap.addAudioTrack.noSection");
      default:
        return error;
    }
  }
}
