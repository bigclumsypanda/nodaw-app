import { useCallback, useSyncExternalStore } from "react";

import type { MixEqSpectrumProps } from "@/Views/Models/Song/Interfaces/MixEqSpectrumProps";
import { EqSpectrumPath } from "@/Views/Models/Song/Models/EqSpectrumPath";

export function MixEqSpectrum({ spectrum }: MixEqSpectrumProps)
{
  const levels = useSyncExternalStore(useCallback((listener: () => void) => spectrum.subscribe(listener), [spectrum]), () => spectrum.snapshot());

  if (levels === null) {
    return null;
  }

  return (
    <g aria-hidden="true" className="pointer-events-none" data-testid="mix-fx-eq-spectrum">
      <path className="fill-muted-foreground/15 stroke-none" d={EqSpectrumPath.area(levels.pre)} />
      <path className="fill-none stroke-muted-foreground/60" d={EqSpectrumPath.line(levels.post)} strokeWidth={1} />
    </g>
  );
}
