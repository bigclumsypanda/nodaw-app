import { PERCEPTION_HISTORY_LIMIT } from "../Config/ListenPerceptionConfig";
import type { PerceptionReading } from "../Interfaces/PerceptionReading";

export class ListenPerceptionHistory
{
  private static readonly readings = new Map<string, PerceptionReading>();

  static previous(key: string): PerceptionReading | null
  {
    return ListenPerceptionHistory.readings.get(key) ?? null;
  }

  static remember(key: string, reading: PerceptionReading): void
  {
    ListenPerceptionHistory.readings.delete(key);
    ListenPerceptionHistory.readings.set(key, reading);

    if (ListenPerceptionHistory.readings.size > PERCEPTION_HISTORY_LIMIT) {
      const oldest = ListenPerceptionHistory.readings.keys().next().value;

      if (oldest !== undefined) {
        ListenPerceptionHistory.readings.delete(oldest);
      }
    }
  }
}
