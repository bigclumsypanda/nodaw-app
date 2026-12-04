import { FX_BUS_PREFIX, FX_CHAIN_BUSES, FX_MASTER_TARGET } from "../Config/FxKinds";
import type { FxChainTargetRef } from "../Types/FxChainTargetRef";

export class FxChainTarget
{
  private static readonly TRACK = /^[A-Za-z0-9][A-Za-z0-9_-]*(?:\/[A-Za-z0-9][A-Za-z0-9_-]*)?$/u;

  static of(target: string): FxChainTargetRef | null
  {
    if (target === FX_MASTER_TARGET) {
      return { kind: "master" };
    }

    if (target.startsWith(FX_BUS_PREFIX)) {
      const bus = FX_CHAIN_BUSES.find((name) => `${FX_BUS_PREFIX}${name}` === target);

      return bus === undefined ? null : { kind: "bus", bus };
    }

    return FxChainTarget.TRACK.test(target) ? { kind: "track", id: target } : null;
  }

  static isMix(target: string): boolean
  {
    return FxChainTarget.of(target)?.kind !== "track";
  }
}
