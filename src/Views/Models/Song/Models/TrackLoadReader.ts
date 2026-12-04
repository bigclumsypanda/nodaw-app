import type { PlaybackSession } from "@/Application/Audio/Models/PlaybackSession";

import type { PlaybackTelemetryStore } from "./PlaybackTelemetryStore";

export class TrackLoadReader
{
  static read(telemetry: PlaybackTelemetryStore, session: PlaybackSession): ReadonlyMap<string, number>
  {
    if (!telemetry.playing()) {
      return new Map();
    }

    const costs = telemetry.loadView().trackLoad;
    const tracks = session.currentPlan()?.tracks ?? [];

    return new Map(tracks.flatMap((track, index) => (costs[index] === undefined ? [] : [[track.id, costs[index]] as const])));
  }
}
