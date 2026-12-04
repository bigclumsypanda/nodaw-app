import { invoke } from "@tauri-apps/api/core";

import { NativeErrorMapper } from "@/Application/Errors/NativeErrorMapper";
import type { BouncedTrack, RenderAheadPort, RenderAheadUsage, StoredBounce } from "@/Application/Ports/Interfaces/RenderAheadPort";

export class RenderAheadAdapter
{
  static create(): RenderAheadPort
  {
    return {
      bounceTrack: (job, track, urgent = false, project = null) => RenderAheadAdapter.call<BouncedTrack>("render_ahead.bounce", { request: { job, track, urgent, project } }),
      cancelBounce: (job) => RenderAheadAdapter.call<void>("render_ahead.cancel", { request: { job } }),
      renderAheadUsage: (project = null) => RenderAheadAdapter.call<RenderAheadUsage>("render_ahead.usage", { request: { project } }),
      clearRenderAhead: (project = null) => RenderAheadAdapter.call<RenderAheadUsage>("render_ahead.clear", { request: { project } }),
      pinRenderAhead: async (keys, project = null) => (await RenderAheadAdapter.call<RenderAheadUsage>("render_ahead.pin", { request: { keys, project } })).bytes,
      leaseRenderAhead: (keys) => RenderAheadAdapter.call<number>("render_ahead.lease", { request: { keys } }),
      releaseRenderAhead: (lease) => RenderAheadAdapter.call<undefined>("render_ahead.release", { request: { lease } }),
      storedRenderAhead: (keys, project = null) => RenderAheadAdapter.call<readonly StoredBounce[]>("render_ahead.stored", { request: { keys, project } }),
    };
  }

  private static async call<T>(command: string, arguments_?: Record<string, unknown>): Promise<T>
  {
    try {
      return await invoke<T>(command, arguments_);
    } catch (error) {
      throw NativeErrorMapper.fromPayload(error);
    }
  }
}
