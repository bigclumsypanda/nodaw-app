export type AutoMixCompressor = { readonly kind: "adaptive"; readonly thresholdDb: number } | { readonly kind: "removed"; readonly crestDb: number };
