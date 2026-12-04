import { SCORE_VOLUME_MIX_PARAMS } from "../Config/ScoreVolumeParams";
import type { ScoreCommand } from "../Types/ScoreCommand";

export class ScoreVolumeCommands
{
  static only(commands: readonly ScoreCommand[]): boolean
  {
    return commands.length > 0 && commands.every((command) => ScoreVolumeCommands.isVolume(command));
  }

  private static isVolume(command: ScoreCommand): boolean
  {
    if (command.kind === "setMix") {
      return ScoreVolumeCommands.volumeOnly(Object.keys(command.params));
    }

    if (command.kind === "adjustMix") {
      return ScoreVolumeCommands.volumeOnly(Object.keys(command.deltas));
    }

    return false;
  }

  private static volumeOnly(params: readonly string[]): boolean
  {
    return params.length > 0 && params.every((param) => SCORE_VOLUME_MIX_PARAMS.has(param));
  }
}
