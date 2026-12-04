import type { RenderPlan } from "@/Application/Audio/Types/RenderPlan";

export interface BounceSection
{
  readonly key: string;
  readonly fromFrame: number;
  readonly toFrame: number;
}

export interface BounceTrackRequest
{
  readonly key: string;
  readonly plan: RenderPlan;
  readonly regions: readonly BounceSection[];
  readonly preRollFrames: number;
}

export interface BouncedTrack
{
  readonly path: string;
  readonly frames: number;
  readonly rendered: number;
  readonly reused: number;
  readonly elapsedMs: number;
}

export interface StoredBounce
{
  readonly key: string;
  readonly bounced: BouncedTrack;
}

export interface RenderAheadUsage
{
  readonly bytes: number;
  readonly projectBytes: number | null;
}

export interface RenderAheadPort
{
  bounceTrack(job: number, request: BounceTrackRequest, urgent?: boolean, project?: string | null): Promise<BouncedTrack>;
  cancelBounce(job: number): Promise<void>;
  renderAheadUsage(project?: string | null): Promise<RenderAheadUsage>;
  clearRenderAhead(project?: string | null): Promise<RenderAheadUsage>;
  pinRenderAhead(keys: readonly string[], project?: string | null): Promise<number>;
  leaseRenderAhead?(keys: readonly string[]): Promise<number>;
  releaseRenderAhead?(lease: number): Promise<void>;
  storedRenderAhead(keys: readonly string[], project?: string | null): Promise<readonly StoredBounce[]>;
}
