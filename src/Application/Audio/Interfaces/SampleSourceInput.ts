import type { RenderPlanWarning } from "@/Application/Audio/Interfaces/RenderPlanWarning";
import type { DependencyRef } from "@/Application/Audio/Types/DependencyRef";
import type { ContentLookup } from "@/Application/Content/Interfaces/ContentLookup";

export interface SampleSourceInput
{
  readonly track: string;
  readonly content: ContentLookup | null;
  readonly samples: ReadonlySet<string>;
  readonly packRefs: Map<string, DependencyRef>;
  readonly warnings: RenderPlanWarning[];
}
