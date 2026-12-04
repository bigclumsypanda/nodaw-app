import { FineDrag } from "./FineDrag";
import type { SliderFineDragTarget } from "./Interfaces/SliderFineDragTarget";

// The caller must stop the press reaching Radix; moves and release are stopped on the window before Radix sees them.
export class SliderFineDrag
{
  static begin(root: HTMLElement, press: PointerEvent, target: SliderFineDragTarget): void
  {
    const box = root.getBoundingClientRect();
    const length = target.vertical ? box.height : box.width;

    if (length <= 0) {
      return;
    }

    const span = target.max - target.min;
    const thumb = root.querySelector<HTMLElement>('[data-slot="slider-thumb"]');
    const onThumb = press.target instanceof Element && press.target.closest('[data-slot="slider-thumb"]') !== null;
    const along = (point: { readonly clientX: number; readonly clientY: number }): number => (target.vertical ? box.bottom - point.clientY : point.clientX - box.left);
    const start = onThumb ? target.value : SliderFineDrag.snap(target.min + (along(press) / length) * span, target);
    const fine = new FineDrag(press);
    let value = start;

    if (start !== target.value) {
      target.change(start);
    }

    root.setPointerCapture(press.pointerId);
    thumb?.focus({ preventScroll: true });

    const move = (event: PointerEvent): void => {
      if (event.pointerId !== press.pointerId) {
        return;
      }

      event.stopPropagation();

      const next = SliderFineDrag.snap(start + ((along(fine.move(event)) - along(press)) / length) * span, target);

      if (next !== value) {
        value = next;
        target.change(next);
      }
    };

    const end = (event: PointerEvent): void => {
      if (event.pointerId !== press.pointerId) {
        return;
      }

      event.stopPropagation();
      window.removeEventListener("pointermove", move, true);
      window.removeEventListener("pointerup", end, true);
      window.removeEventListener("pointercancel", end, true);

      if (root.hasPointerCapture(press.pointerId)) {
        root.releasePointerCapture(press.pointerId);
      }

      target.commit(value);
    };

    window.addEventListener("pointermove", move, true);
    window.addEventListener("pointerup", end, true);
    window.addEventListener("pointercancel", end, true);
  }

  private static snap(value: number, target: SliderFineDragTarget): number
  {
    const steps = Math.round((value - target.min) / target.step);
    const decimals = (String(target.step).split(".")[1] ?? "").length;

    return Number(Math.min(Math.max(target.min + steps * target.step, target.min), target.max).toFixed(decimals));
  }
}
