import type { WelcomeTourSlide } from "../Interfaces/WelcomeTourSlide";

export const WELCOME_TOUR_VERSION = 3;

export const WELCOME_TOUR_SLIDES: readonly WelcomeTourSlide[] = [
  { id: "welcome", media: { kind: "art", art: "welcome" }, points: 0 },
  {
    id: "mcp",
    media: { kind: "screenshot", image: "mcp", width: 2858, height: 1590, markers: [{ x: 3, y: 86.5 }, { x: 84.4, y: 30.8 }, { x: 17.7, y: 74.1 }] },
    points: 3,
  },
  {
    id: "connectAi",
    media: { kind: "screenshot", image: "providers", width: 2590, height: 1935, markers: [{ x: 86, y: 42.6 }, { x: 5.3, y: 60.7 }, { x: 5.9, y: 24.8 }] },
    points: 3,
  },
  { id: "assistant", media: { kind: "art", art: "assistant" }, points: 3 },
  {
    id: "board",
    media: { kind: "screenshot", image: "board", width: 2665, height: 1870, markers: [{ x: 8.9, y: 7.6 }, { x: 55.4, y: 18 }, { x: 19, y: 27.5 }, { x: 67.5, y: 37.5 }] },
    points: 4,
  },
  {
    id: "sound",
    media: { kind: "screenshot", image: "sound", width: 2240, height: 2075, markers: [{ x: 14, y: 53.1 }, { x: 31.3, y: 63.4 }, { x: 53.3, y: 81.8 }, { x: 60.9, y: 49.4 }] },
    points: 4,
  },
  {
    id: "drawer",
    media: { kind: "screenshot", image: "drawer", width: 3142, height: 2075, markers: [{ x: 49.7, y: 31.3 }, { x: 7.6, y: 51.3 }, { x: 40, y: 72 }, { x: 63.9, y: 26.9 }] },
    points: 4,
  },
  {
    id: "effects",
    media: { kind: "screenshot", image: "effects", width: 3570, height: 2075, markers: [{ x: 8.3, y: 36 }, { x: 21, y: 57.9 }, { x: 45.5, y: 57.9 }, { x: 87.5, y: 57.9 }] },
    points: 4,
  },
  {
    id: "agent",
    media: { kind: "screenshot", image: "agent", width: 2590, height: 1930, markers: [{ x: 4.3, y: 14.9 }, { x: 4.3, y: 57 }, { x: 4.3, y: 90.9 }] },
    points: 3,
  },
  { id: "studio", media: { kind: "art", art: "studio" }, points: 2 },
  { id: "ready", media: { kind: "art", art: "ready" }, points: 3 },
];
