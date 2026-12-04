import type { ProviderFetch } from "@/Application/Ports/Types/ProviderFetch";
import type { MockNativeBridge } from "../Models/MockNativeBridge";

export const mcpHttpMockMethods = {
  createMcpFetch(this: MockNativeBridge): ProviderFetch
  {
    return (input, init) => globalThis.fetch(input, init);
  },
};
