import { describe, expect, it } from "vitest";

import { SCRATCH_GESTURES, SCRATCH_MAX_SPEED } from "@/Domain/Music/Expansion/Config/ScratchGestures";
import { ScratchGestureCurves } from "@/Domain/Music/Expansion/Models/ScratchGestureCurves";
import type { ScratchPoint } from "@/Domain/Music/Expansion/Types/ScratchCurves";

const STEP = { seconds: 0.5, depth: 0.5, speed: 1 };

function faderAt(points: readonly ScratchPoint[], at: number): number
{
  const after = points.findIndex((point) => point.at > at);
  const next = points[after];
  const previous = points[after - 1];

  if (after <= 0 || next === undefined || previous === undefined) {
    return after === 0 ? 0 : (points.at(-1)?.value ?? 0);
  }

  return previous.value + ((next.value - previous.value) * (at - previous.at)) / (next.at - previous.at);
}

describe("ScratchGestureCurves", () => {
  it("brings every hand stroke back to where it started, from rest to rest, within the deck's speed", () => {
    for (const gesture of ["baby", "forward", "chirp", "transformer", "flare", "scribble", "tear"] as const) {
      const { motion, startOffset } = ScratchGestureCurves.curves(gesture, STEP);

      expect(ScratchGestureCurves.travel(motion), gesture).toBeCloseTo(0, 9);
      expect(motion[0]?.value, gesture).toBe(0);
      expect(motion.at(-1)?.value, gesture).toBe(0);
      expect(startOffset, gesture).toBe(0);
    }

    for (const gesture of SCRATCH_GESTURES) {
      const { motion } = ScratchGestureCurves.curves(gesture, { ...STEP, speed: 4, seconds: 0.1, depth: 1 });

      expect(motion.every((point) => Math.abs(point.value) <= SCRATCH_MAX_SPEED), gesture).toBe(true);
    }
  });

  it("opens the crossfader where each gesture is heard", () => {
    const baby = ScratchGestureCurves.curves("baby", STEP);
    const forward = ScratchGestureCurves.curves("forward", STEP);
    const chirp = ScratchGestureCurves.curves("chirp", STEP);
    const transformer = ScratchGestureCurves.curves("transformer", STEP);

    expect([faderAt(baby.fader, 0.1), faderAt(baby.fader, 0.4)]).toEqual([1, 1]);
    expect([faderAt(forward.fader, 0.1), faderAt(forward.fader, 0.4)]).toEqual([1, 0]);
    expect([faderAt(chirp.fader, 0.1), faderAt(chirp.fader, 0.2), faderAt(chirp.fader, 0.3), faderAt(chirp.fader, 0.45)]).toEqual([1, 0, 0, 1]);
    expect([0.03, 0.09, 0.15, 0.21, 0.28, 0.34].map((at) => faderAt(transformer.fader, at))).toEqual([1, 0, 1, 0, 1, 0]);
  });

  it("drives the platter for backspins, tape stops and rewinds and starts them where they stay on the record", () => {
    const backspin = ScratchGestureCurves.curves("backspin", STEP);
    const stop = ScratchGestureCurves.curves("tapestop", STEP);
    const rewind = ScratchGestureCurves.curves("rewind", STEP);

    expect(backspin.motion[0]?.value).toBe(1);
    expect(Math.min(...backspin.motion.map((point) => point.value))).toBe(-8);
    expect(backspin.startOffset).toBeGreaterThan(0);
    expect(backspin.startOffset + ScratchGestureCurves.travel(backspin.motion)).toBeGreaterThanOrEqual(-1e-9);
    expect(rewind.startOffset).toBeCloseTo(-ScratchGestureCurves.travel(rewind.motion), 9);
    expect(stop.motion.map((point) => point.value)).toEqual([...stop.motion.map((point) => point.value)].sort((a, b) => b - a));
    expect(stop.motion.at(-1)?.value).toBe(0);
  });

  it("plays quicker strokes for a faster hand and shorter ones for a slower hand", () => {
    const peak = (speed: number): number => Math.max(...ScratchGestureCurves.curves("baby", { ...STEP, speed }).motion.map((point) => point.value));
    const end = (speed: number): number => ScratchGestureCurves.curves("baby", { ...STEP, speed }).motion.at(-1)?.at ?? 0;

    expect(peak(2)).toBeCloseTo(peak(1) * 2, 9);
    expect(end(2)).toBeCloseTo(STEP.seconds / 2, 9);
    expect(peak(0.5)).toBeCloseTo(peak(1) / 2, 9);
    expect(end(0.5)).toBeCloseTo(STEP.seconds, 9);
  });
});
