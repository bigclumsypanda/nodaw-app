import { DRAG_FOCUS_THRESHOLD_PX } from "./DragFocusConfig";

export class DragFocus
{
  private static end: (() => void) | null = null;

  static follow(element: Element, event: { readonly button: number; readonly clientX: number; readonly clientY: number }, button = 0): void
  {
    if (event.button !== button) {
      return;
    }

    DragFocus.end?.();

    const { clientX, clientY } = event;

    const move = (next: PointerEvent): void => {
      if (Math.hypot(next.clientX - clientX, next.clientY - clientY) >= DRAG_FOCUS_THRESHOLD_PX) {
        element.setAttribute("data-drag-active", "");
        window.removeEventListener("pointermove", move, true);
      }
    };

    const stop = (): void => {
      element.removeAttribute("data-drag-active");
      window.removeEventListener("pointermove", move, true);
      window.removeEventListener("pointerup", stop, true);
      window.removeEventListener("pointercancel", stop, true);
      window.removeEventListener("blur", stop);
      DragFocus.end = null;
    };

    window.addEventListener("pointermove", move, true);
    window.addEventListener("pointerup", stop, true);
    window.addEventListener("pointercancel", stop, true);
    window.addEventListener("blur", stop);
    DragFocus.end = stop;
  }
}
