import type { EngineTelemetry } from "@/Application/Ports/Interfaces/EngineTelemetry";

import { ENGINE_FRAMES_PER_MS, MAX_PLAYHEAD_EXTRAPOLATION_MS } from "../Config/PlaybackTelemetryConfig";
import type { EngineLoadView } from "../Interfaces/EngineLoadView";
import type { PlaybackMeterSlot } from "../Types/PlaybackMeterSlot";
import { PlaybackSpectrumView } from "./PlaybackSpectrumView";

export class PlaybackTelemetryStore
{
  private frame = 0;
  private receivedAt = 0;
  private isPlaying = false;
  private peaks: readonly number[] = [];
  private reductions: readonly number[] = [];
  private readonly listeners = new Set<() => void>();
  private load: EngineLoadView = { load: null, trackLoad: [], realtime: null };
  private readonly loadListeners = new Set<() => void>();
  readonly spectrum = new PlaybackSpectrumView();

  update(telemetry: EngineTelemetry): void
  {
    this.updateLoad(telemetry);
    this.spectrum.update(telemetry.spectrum);
    this.reductions = telemetry.gainReduction;

    const changed = telemetry.frame !== this.frame || telemetry.playing !== this.isPlaying || !this.samePeaks(telemetry.meters);

    if (!changed) {
      return;
    }

    this.frame = telemetry.frame;
    this.receivedAt = performance.now();
    this.isPlaying = telemetry.playing;
    this.peaks = telemetry.meters;

    for (const listener of this.listeners) {
      listener();
    }
  }

  position(): number
  {
    return this.frame;
  }

  estimatedPosition(now: number): number
  {
    if (!this.isPlaying) {
      return this.frame;
    }

    const elapsed = Math.min(Math.max(now - this.receivedAt, 0), MAX_PLAYHEAD_EXTRAPOLATION_MS);

    return this.frame + elapsed * ENGINE_FRAMES_PER_MS;
  }

  playing(): boolean
  {
    return this.isPlaying;
  }

  meter(slot: PlaybackMeterSlot): number
  {
    const count = this.peaks.length;
    let index = slot;

    if (slot === "masterLeft") {
      index = count >= 2 ? count - 2 : -1;
    } else if (slot === "masterRight") {
      index = count - 1;
    }

    const peak = typeof index === "number" && index >= 0 ? this.peaks[index] : undefined;

    return Math.max(peak ?? 0, 0);
  }

  gainReduction(track: number): number
  {
    return Math.max(0, this.reductions[track] ?? 0);
  }

  subscribe(listener: () => void): () => void
  {
    this.listeners.add(listener);

    return () => this.listeners.delete(listener);
  }

  loadView(): EngineLoadView
  {
    return this.load;
  }

  subscribeLoad(listener: () => void): () => void
  {
    this.loadListeners.add(listener);

    return () => this.loadListeners.delete(listener);
  }

  private updateLoad(telemetry: EngineTelemetry): void
  {
    const next: EngineLoadView = { load: telemetry.load, trackLoad: telemetry.trackLoad, realtime: telemetry.realtime };

    if (JSON.stringify(next) === JSON.stringify(this.load)) {
      return;
    }

    this.load = next;

    for (const listener of this.loadListeners) {
      listener();
    }
  }

  private samePeaks(next: readonly number[]): boolean
  {
    return next.length === this.peaks.length && next.every((value, index) => value === this.peaks[index]);
  }
}
