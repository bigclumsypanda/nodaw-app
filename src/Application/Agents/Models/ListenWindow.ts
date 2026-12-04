import { MAX_ANALYSIS_FRAMES } from "../Config/ListenStripConfig";

export class ListenWindow
{
  static of(
    range: { readonly fromFrame: number; readonly toFrame: number },
    loop: boolean,
  ): { readonly toFrame: number; readonly clamped: boolean; readonly seamPeriod: number | null; readonly analysisToFrame: number; readonly note: string | null }
  {
    const rangeFrames = range.toFrame - range.fromFrame;
    const clamped = rangeFrames > MAX_ANALYSIS_FRAMES;
    const toFrame = clamped ? range.fromFrame + MAX_ANALYSIS_FRAMES : range.toFrame;
    const seamPeriod = loop && rangeFrames * 2 <= MAX_ANALYSIS_FRAMES ? rangeFrames : null;
    const analysisToFrame = seamPeriod === null ? toFrame : range.fromFrame + seamPeriod * 2;
    const note = clamped ? `range clamped to the first ${MAX_ANALYSIS_FRAMES / 48_000} s (request a section or bars for a smaller window)` : null;

    return { toFrame, clamped, seamPeriod, analysisToFrame, note };
  }
}
