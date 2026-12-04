import type { PlanEvent } from "../Types/PlanEvent";
import type { PlanEventKind } from "../Types/PlanEventKind";

export class PlanNoteIds
{
  private readonly ids = new Map<number, number>();

  of(id: number): number
  {
    let ordinal = this.ids.get(id);

    if (ordinal === undefined) {
      ordinal = this.ids.size;
      this.ids.set(id, ordinal);
    }

    return ordinal;
  }

  static canonical(events: readonly PlanEvent[]): PlanEvent[]
  {
    const ids = new PlanNoteIds();

    return events.map((event) => ({ ...event, kind: PlanNoteIds.renumbered(event.kind, ids) }));
  }

  private static renumbered(kind: PlanEventKind, ids: PlanNoteIds): PlanEventKind
  {
    return kind.kind === "noteOn" || kind.kind === "noteOff" ? { ...kind, id: ids.of(kind.id) } : kind;
  }
}
