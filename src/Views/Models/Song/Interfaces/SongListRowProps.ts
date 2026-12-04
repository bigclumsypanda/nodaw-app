import type { ReactNode } from "react";

import type { SongSummary } from "@/Application/Songs/Interfaces/SongSummary";

import type { PlaybackTelemetryStore } from "../Models/PlaybackTelemetryStore";
import type { SongDragHandle } from "./SongDragHandle";
import type { SongListActions } from "./SongListActions";

export interface SongListRowProps
{
  readonly song: SongSummary;
  readonly cover: string | null;
  readonly index: number;
  readonly count: number;
  readonly active: boolean;
  readonly playing: boolean;
  readonly expanded: boolean;
  readonly editing: boolean;
  readonly handle: SongDragHandle;
  readonly telemetry: PlaybackTelemetryStore;
  readonly actions: SongListActions;
  readonly onToggleExpanded: () => void;
  readonly children: ReactNode;
}
