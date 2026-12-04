import type { TrackBadgeSize } from "../Types/TrackBadgeSize";

export const TRACK_BADGE_SIZES = {
  xs: { tile: "size-5 rounded", icon: "size-3.5" },
  sm: { tile: "size-6 rounded-md", icon: "size-4" },
  md: { tile: "size-8 rounded-md", icon: "size-5" },
  lg: { tile: "size-10 rounded-lg", icon: "size-6" },
} as const satisfies Record<TrackBadgeSize, { readonly tile: string; readonly icon: string }>;
