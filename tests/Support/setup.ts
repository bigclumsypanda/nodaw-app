import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { toast } from "sonner";
import { afterEach, beforeEach, vi } from "vitest";

import { i18n, I18nInitializer } from "@/Views/Translations";

import { MissingTranslationGuard } from "./MissingTranslationGuard";

I18nInitializer.setup("en");
MissingTranslationGuard.install();

// Radix overlays open on pointerdown/pointerup; jsdom lacks PointerEvent (before v30) and pointer capture.
if (typeof window !== "undefined") {
  if (window.PointerEvent === undefined) {
    class PointerEventPolyfill extends MouseEvent
    {
      readonly pointerId: number;
      readonly pointerType: string;
      readonly width: number;
      readonly height: number;
      readonly isPrimary: boolean;

      constructor(type: string, params: PointerEventInit = {})
      {
        super(type, params);
        this.pointerId = params.pointerId ?? 0;
        this.pointerType = params.pointerType ?? "mouse";
        this.width = params.width ?? 1;
        this.height = params.height ?? 1;
        this.isPrimary = params.isPrimary ?? true;
      }
    }

    window.PointerEvent = PointerEventPolyfill as unknown as typeof PointerEvent;
  }

  if (window.HTMLElement.prototype.hasPointerCapture === undefined) {
    window.HTMLElement.prototype.hasPointerCapture = function hasPointerCapture() {
      return false;
    };
  }

  if (window.HTMLElement.prototype.setPointerCapture === undefined) {
    window.HTMLElement.prototype.setPointerCapture = function setPointerCapture() {
      return undefined;
    };
  }

  if (window.HTMLElement.prototype.releasePointerCapture === undefined) {
    window.HTMLElement.prototype.releasePointerCapture = function releasePointerCapture() {
      return undefined;
    };
  }

  if (window.HTMLElement.prototype.scrollIntoView === undefined) {
    window.HTMLElement.prototype.scrollIntoView = function scrollIntoView() {
      return undefined;
    };
  }
}

if (typeof window !== "undefined" && window.ResizeObserver === undefined) {
  class ResizeObserverStub implements ResizeObserver
  {
    observe(): void
    {
      return;
    }

    unobserve(): void
    {
      return;
    }

    disconnect(): void
    {
      return;
    }
  }

  window.ResizeObserver = ResizeObserverStub;
}

if (typeof window !== "undefined" && window.HTMLElement.prototype.scrollTo === undefined) {
  window.HTMLElement.prototype.scrollTo = function scrollTo() {
    return undefined;
  };
}

// jsdom evaluates :popover-open/:modal pathologically slowly (seconds per menu); nothing is in the top layer.
if (typeof window !== "undefined") {
  const topLayerSelectors = new Set([":popover-open", ":modal"]);
  const descriptor = Object.getOwnPropertyDescriptor(window.Element.prototype, "matches");
  const nativeMatches = descriptor?.value as ((this: Element, selectors: string) => boolean) | undefined;

  if (nativeMatches !== undefined) {
    Object.defineProperty(window.Element.prototype, "matches", {
      ...descriptor,
      value: function matches(this: Element, selectors: string): boolean {
        return topLayerSelectors.has(selectors) ? false : nativeMatches.call(this, selectors);
      },
    });
  }
}

beforeEach(() => {
  if (typeof window !== "undefined") {
    window.matchMedia = vi.fn().mockImplementation((query: string) =>
      ({
        matches: false,
        media: query,
        onchange: null,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
        dispatchEvent: vi.fn(() => true),
      }) as MediaQueryList
    );
  }
});

afterEach(async () => {
  cleanup();
  toast.dismiss();
  MissingTranslationGuard.assertNoneMissing();
  vi.useRealTimers();
  await i18n.changeLanguage("en");

  if (typeof document !== "undefined") {
    document.documentElement.className = "";
    document.documentElement.lang = "en";
  }
});
