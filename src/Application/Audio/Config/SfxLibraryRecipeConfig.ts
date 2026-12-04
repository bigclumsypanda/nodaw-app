export const SFX_LIBRARY_VARIATION = [
  "filter f lp cutoff=18000 res=0.7",
  "env amp a=0.0001 d=0.25 s=0.95 r=20 -> amp",
  "vary s.tuneCents range=-50..50",
  "vary s.startS range=0..0.0008",
  "vary s.level range=0.475..0.525",
  "vary f.cutoffHz range=10000..18000",
  "vary amp.sustain range=0.88..1",
].join(" | ");
