import { SCORE_PRNG_SPEC } from "../../Score/Config/ScoreVersions";

// Keys derive from the canonical text only; FNV-1a hashes the key, mulberry32 draws; both versioned with `gen`.
export class DeterministicRandom
{
  static readonly spec: string = SCORE_PRNG_SPEC;
  static hashKey(key: string): number
  {
    let hash = 0x811c9dc5;

    for (let i = 0; i < key.length; i += 1) {
      hash ^= key.charCodeAt(i);
      hash = Math.imul(hash, 0x01000193);
    }

    return hash >>> 0;
  }

  static valueForKey(key: string): number
  {
    let state = DeterministicRandom.hashKey(key);

    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);

    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  static gridKey(namespace: string, lane: string, gridTick: number): string
  {
    return `v1:${namespace}:${lane}:${gridTick}`;
  }

  static noteKey(namespace: string, onsetTick: number, pitch: number, order: number): string
  {
    return `v1:${namespace}:${onsetTick}:${pitch}:${order}`;
  }
}
