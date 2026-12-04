import { SHARE_ALIKE_LICENSE_PREFIX } from "../Config/LicenseKindConfig";

export class LicenseKind
{
  static isShareAlike(licenseId: string): boolean
  {
    return licenseId.startsWith(SHARE_ALIKE_LICENSE_PREFIX);
  }
}
