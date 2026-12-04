import { COVER_ADVISED_EDGE, COVER_MIN_EDGE } from "@/Domain/Project/Config/SongMetadataConfig";

export class CoverHint
{
  static of(width: number, height: number): "unknown" | "notSquare" | "small" | "good" | "advised"
  {
    if (width === 0 || height === 0) {
      return "unknown";
    }

    if (Math.abs(width - height) > Math.max(width, height) * 0.01) {
      return "notSquare";
    }

    if (width < COVER_MIN_EDGE) {
      return "small";
    }

    return width >= COVER_ADVISED_EDGE ? "advised" : "good";
  }
}
