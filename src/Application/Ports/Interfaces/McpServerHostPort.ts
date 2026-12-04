import type { McpServerHostListener } from "../Types/McpServerHostListener";
import type { McpServerHostReply } from "../Types/McpServerHostReply";
import type { McpServerStatus } from "../Types/McpServerStatus";
import type { McpServerStartRequest } from "./McpServerStartRequest";

// No authentication: exposure is the only access control (loopback by default); answer each request exactly once.
export interface McpServerHostPort
{
  startMcpServer(request: McpServerStartRequest): Promise<McpServerStatus>;
  stopMcpServer(): Promise<McpServerStatus>;
  getMcpServerStatus(): Promise<McpServerStatus>;
  setMcpServerInstructions(instructions: string): Promise<void>;
  respondToMcpServer(requestId: string, reply: McpServerHostReply): Promise<void>;
  listenForMcpServerRequests(listener: McpServerHostListener): Promise<() => void>;
}
