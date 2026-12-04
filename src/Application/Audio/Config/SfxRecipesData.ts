export type SfxRecipe = {
  readonly id: string;
  readonly name: string;
  readonly tags: readonly string[];
  readonly description: string;
  readonly text: string;
};

export const SFX_RECIPES: readonly SfxRecipe[] = [
  {
    id: "coin",
    name: "Coin Pickup",
    tags: ["ui", "coin", "game", "bright", "reward"],
    description: "A classic rising coin pickup: a triangle blip jumps one step higher for a bright arcade reward.",
    text:
      "zzfx blip v=5 freq=988 shape=1 a=0.001 decay=0.6 svolume=0.5 rel=0.12 rnd=0 jump=330 jumptime=0.08 | filter f1 lp cutoff=6000 res=0.8 | gain g1 level=2.0 | env amp a=0.001 d=0.65 s=0 r=0.12 -> amp | vary blip.frequency range=950..1030 | vary blip.pitchJump range=300..360 | vary blip.decay range=0.55..0.65 | vary blip.shapeCurve range=1.3..1.7 | vary f1.cutoffHz range=5200..6800",
  },
  {
    id: "laser",
    name: "Laser",
    tags: ["game", "laser", "sweep", "down", "retro"],
    description: "A retro laser shot: a saw one-shot sweeping down through drive, chorus and echo.",
    text:
      "zzfx zap v=5 freq=1700 shape=2 a=0.001 decay=1.0 svolume=0.85 rel=0.2 rnd=0 slide=-9 dslide=-30 | zzfx zap2 v=4 freq=850 shape=2 a=0.001 decay=1.0 svolume=0.6 rel=0.2 rnd=0 slide=-4.5 dslide=-15 | filter f1 lp cutoff=5200 res=1.0 | distortion dist1 drive=0.6 tone=0.6 mix=0.6 | gain g1 level=2.0 | chorus ch1 rate=2.2 depth=0.3 mix=0.3 | delay tail1 frames=4800 mix=0.34 feedback=0.45 | env amp a=0.001 d=1.0 s=0 r=0.25 -> amp | vary zap.frequency range=1550..1850 | vary zap.slide range=-11..-7 | vary zap.decay range=0.9..1 | vary dist1.drive range=0.5..0.7 | vary tail1.mix range=0.26..0.4",
  },
];
