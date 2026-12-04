import type { RenderAheadPort } from "@/Application/Ports/Interfaces/RenderAheadPort";

import type { MockNativeBridge } from "../Models/MockNativeBridge";

export const renderAheadMockMethods: ThisType<MockNativeBridge> & RenderAheadPort = {
  bounceTrack(this: MockNativeBridge)
  {
    this.calls.push("bounceTrack");

    return Promise.reject(new Error("dev:web prepares no tracks"));
  },

  cancelBounce(this: MockNativeBridge)
  {
    return Promise.resolve();
  },

  renderAheadUsage(this: MockNativeBridge)
  {
    return Promise.resolve({ bytes: 0, projectBytes: null });
  },

  clearRenderAhead(this: MockNativeBridge)
  {
    return Promise.resolve({ bytes: 0, projectBytes: null });
  },

  pinRenderAhead(this: MockNativeBridge)
  {
    return Promise.resolve(0);
  },

  storedRenderAhead(this: MockNativeBridge)
  {
    return Promise.resolve([]);
  },
};
