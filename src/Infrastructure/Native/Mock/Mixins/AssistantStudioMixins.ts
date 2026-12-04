import type { AssistantLibraryCandidate, AssistantLocations, AssistantStudioPort } from "@/Application/Ports/Interfaces/AssistantStudioPort";

import type { MockNativeBridge } from "../Models/MockNativeBridge";

const LOCATIONS: AssistantLocations = {
  platform: "linux",
  libraries: "/home/user/Documents/NoDAW/Libraries",
  exports: "/home/user/Music/NoDAW",
  content: null,
  clap: "/home/user/.clap",
  vst3: "/home/user/.vst3",
};

export const assistantStudioMockMethods: ThisType<MockNativeBridge> & AssistantStudioPort = {
  assistantLocations(this: MockNativeBridge): Promise<AssistantLocations>
  {
    this.calls.push("assistantLocations");

    return Promise.resolve(LOCATIONS);
  },

  assistantLibraryCandidates(this: MockNativeBridge): Promise<readonly AssistantLibraryCandidate[]>
  {
    this.calls.push("assistantLibraryCandidates");

    return Promise.resolve([]);
  },
};
