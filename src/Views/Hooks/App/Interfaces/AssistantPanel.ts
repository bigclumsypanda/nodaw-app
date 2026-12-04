import type { RefObject } from "react";
import type { PanelImperativeHandle } from "react-resizable-panels";

export interface AssistantPanel
{
  readonly open: boolean;
  readonly panelRef: RefObject<PanelImperativeHandle | null>;
  readonly onResize: (widthPixels: number) => void;
  readonly toggle: () => void;
  readonly reveal: () => void;
}
