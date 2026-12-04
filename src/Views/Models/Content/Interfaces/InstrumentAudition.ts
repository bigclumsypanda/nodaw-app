import type { ContentPackInstrument } from "@/Application/Ports/Interfaces/ContentPort";

export interface InstrumentAudition
{
  readonly playing: string | null;
  readonly error: string | null;
  readonly play: (instrument: ContentPackInstrument) => void;
  readonly stop: () => void;
}
