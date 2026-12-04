import type { AppHealth } from "@/Application/Ports/Interfaces/AppHealth";
import type { AppMetadata } from "@/Application/Ports/Interfaces/AppMetadata";
import type { ExternalOpenEvent } from "@/Application/Ports/Interfaces/ExternalOpenEvent";
import type { PickedPath } from "@/Application/Ports/Interfaces/PickedPath";

import type { MockProviderConfig } from "./MockProviderConfig";
import type { MockScopes } from "./MockScopes";

export interface MockNativeBridgeOptions
{
  metadata?: AppMetadata;
  health?: AppHealth;
  files?: Readonly<Record<string, string>>;
  scopes?: MockScopes;
  provider?: MockProviderConfig;
  nextOpenPick?: PickedPath | null;
  nextSavePick?: PickedPath | null;
  initialExternalOpenEvents?: readonly ExternalOpenEvent[];
  nextDiagnosticsPick?: PickedPath | null;
  contentIndexUrl?: string;
}
