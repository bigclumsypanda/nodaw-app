import type { PlanEvent } from "../Types/PlanEvent";
import type { PlanEventKind } from "../Types/PlanEventKind";

export class RenderAheadState
{
  private readonly held = new Map<number, PlanEvent>();
  private taps: { frame: number; notes: PlanEventKind[] } | null = null;
  private readonly controls = new Map<number, number>();
  private bend: number | null = null;
  private readonly raw = new Map<string, number>();

  take(event: PlanEvent): void
  {
    const kind = event.kind;

    switch (kind.kind) {
      case "noteOn":
        this.held.set(kind.id, event);

        return;
      case "noteOff":
        this.release(kind.id, event.frame);

        return;
      case "control":
        this.controls.set(kind.controller, kind.value);

        return;
      case "pitchBend":
        this.bend = kind.semitones;

        return;
      case "midi":
        this.raw.set(`${kind.status},${kind.data1}`, kind.data2);

        return;
    }
  }

  describe(format: (kind: PlanEventKind) => string): string
  {
    const held = [...this.held.values()].map((event) => `${event.frame}:${format(event.kind)}`);
    const taps = this.taps === null ? "" : `${this.taps.frame}:${this.taps.notes.map(format).join("+")}`;
    const controls = [...this.controls].sort((left, right) => left[0] - right[0]).map(([controller, value]) => `${controller}=${value}`);
    const raw = [...this.raw].sort((left, right) => left[0].localeCompare(right[0])).map(([key, value]) => `${key}=${value}`);

    return `${held.join(";")}|${taps}|${controls.join(",")}|${this.bend ?? ""}|${raw.join(",")}`;
  }

  private release(id: number, frame: number): void
  {
    const on = this.held.get(id);

    this.held.delete(id);

    if (on === undefined || frame > on.frame + 1) {
      return;
    }

    if (this.taps === null || this.taps.frame !== on.frame) {
      this.taps = { frame: on.frame, notes: [] };
    }

    this.taps.notes.push(on.kind);
  }
}
