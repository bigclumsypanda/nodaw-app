export interface EngineStatus
{
  readonly state: string;
  readonly detail: string;
  readonly channel: string;
  readonly sampleRate: number;
  readonly bufferFrames: number;
  readonly playing: boolean;
  readonly positionFrames: number;
  readonly loopStart: number | null;
  readonly loopEnd: number | null;
  readonly xruns: number;
  readonly pendingUpdates: number;
  readonly hasPlan: boolean;
  readonly deviceId: string | null;
  readonly generation: number;
  readonly droppedUpdates: number;
  readonly leakedReclaims: number;
}
