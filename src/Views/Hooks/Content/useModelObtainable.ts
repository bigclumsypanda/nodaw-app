import { useContext } from "react";

import type { ContentModelKind } from "@/Application/Ports/Interfaces/ContentPort";
import { ContentContext } from "@/Views/Providers/Content/content-context";

export function useModelObtainable(kind: ContentModelKind): boolean
{
  return useContext(ContentContext)?.catalog.obtainable(kind) ?? true;
}
