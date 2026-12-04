import type { GearItem } from "../Interfaces/GearItem";

export class GearAssetFacts
{
  static matches(item: GearItem, asset: string): boolean
  {
    const match = /^(amp|cab)-([0-9a-f]{8})-/u.exec(asset);

    return match !== null && match[1] === item.kind && item.sha256.startsWith(match[2] ?? "-");
  }
}
