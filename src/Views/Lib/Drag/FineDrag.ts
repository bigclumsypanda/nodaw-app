import { FINE_DRAG_SCALE, FINE_DRAG_SHIFT_SCALE } from "./DragFocusConfig";
import type { PointerPosition } from "./Interfaces/PointerPosition";

export class FineDrag
{
  private lastX: number;
  private lastY: number;
  private x: number;
  private y: number;

  constructor(press: PointerPosition)
  {
    this.lastX = this.x = press.clientX;
    this.lastY = this.y = press.clientY;
  }

  move(event: PointerPosition & { readonly shiftKey: boolean }): PointerPosition
  {
    const scale = event.shiftKey ? FINE_DRAG_SHIFT_SCALE : FINE_DRAG_SCALE;

    this.x += (event.clientX - this.lastX) * scale;
    this.y += (event.clientY - this.lastY) * scale;
    this.lastX = event.clientX;
    this.lastY = event.clientY;

    return { clientX: this.x, clientY: this.y };
  }
}
