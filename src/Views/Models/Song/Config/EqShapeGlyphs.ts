import type { FX_EQ_SHAPES } from "@/Domain/Music/Score/Config/FxKinds";

export const EQ_SHAPE_GLYPHS = {
  bell: { layers: [{ paths: ["M2 17h4c3 0 4-11 6-11s3 11 6 11h4"] }] },
  lowshelf: { layers: [{ paths: ["M2 7h5c3 0 4 10 7 10h8"] }] },
  highshelf: { layers: [{ paths: ["M2 17h8c3 0 4-10 7-10h5"] }] },
  lowcut: { layers: [{ paths: ["M5 21c1-8 4-12 8-12h9"] }] },
  highcut: { layers: [{ paths: ["M2 9h9c4 0 7 4 8 12"] }] },
} as const satisfies Record<(typeof FX_EQ_SHAPES)[number], { readonly layers: readonly { readonly paths: readonly string[] }[] }>;
