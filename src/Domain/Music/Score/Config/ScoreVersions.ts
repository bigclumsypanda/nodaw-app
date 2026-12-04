// Expansion must reproduce the exact output of the generator version the score header records as `gen=N`.
export const SCORE_GEN_VERSION = 1;

// PRNG contract for `gen=1`: FNV-1a (32-bit) key hash seeds mulberry32; covered by randomness-identity fixtures.
export const SCORE_PRNG_SPEC = "fnv1a32/mulberry32" as const;
