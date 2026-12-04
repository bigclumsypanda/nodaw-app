import { PLAN_SAMPLE_RATE } from "@/Application/Audio/Config/AudioPlanConfig";

export class SongPositionFormat
{
  static format(frames: number): string
  {
    const totalSeconds = frames / PLAN_SAMPLE_RATE;
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds - minutes * 60;

    return `${minutes}:${seconds.toFixed(1).padStart(4, "0")}`;
  }
}
