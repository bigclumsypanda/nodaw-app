import type { ListenEventWindow } from "../Types/ListenEventWindow";

export class ListenEventWindowReport
{
  static read(metrics: Record<string, unknown> | null): ListenEventWindow | null
  {
    const value = metrics?.["eventWindow"];

    if (typeof value !== "object" || value === null) {
      return null;
    }

    const record = value as Record<string, unknown>;
    const number = (key: string): number | null => (typeof record[key] === "number" && Number.isFinite(record[key]) ? record[key] : null);

    return {
      durationMs: number("durationMs"),
      rmsDbfs: number("rmsDbfs"),
      peakDbfs: number("peakDbfs"),
      attackMs: number("attackMs"),
      centroidHz: number("centroidHz"),
    };
  }

  static summary(eventWindow: ListenEventWindow | null): string
  {
    if (eventWindow === null) {
      return "";
    }

    if (eventWindow.rmsDbfs === null || eventWindow.durationMs === null) {
      return " · event window is silent";
    }

    const parts = [
      `${eventWindow.durationMs.toFixed(0)} ms`,
      `RMS ${eventWindow.rmsDbfs.toFixed(1)} dBFS`,
      `peak ${eventWindow.peakDbfs === null ? "—" : `${eventWindow.peakDbfs.toFixed(1)} dBFS`}`,
      `attack ${eventWindow.attackMs === null ? "—" : `${eventWindow.attackMs.toFixed(1)} ms`}`,
      `centroid ${eventWindow.centroidHz === null ? "—" : `${eventWindow.centroidHz.toFixed(0)} Hz`}`,
    ];

    return ` · event ${parts.join(", ")}`;
  }
}
