export class GearAssetNames
{
  static display(asset: string): string
  {
    const file = asset.split("/").at(-1) ?? asset;

    return file.replace(/^(amp|cab)-[0-9a-f]{8}-/u, "").replace(/\.(nam|wav)$/u, "").replaceAll("-", " ");
  }
}
