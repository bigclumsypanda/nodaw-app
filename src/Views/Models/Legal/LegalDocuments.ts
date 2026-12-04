import licenseText from "../../../../LICENSE.txt?raw";
import pluginsText from "../../../../PLUGINS_AND_LICENSES.txt?raw";

export const LICENSE_TEXT: string = licenseText;

export const LEGAL_COPYRIGHT_HOLDER = "Andrii Plaksin";

export const LEGAL_COPYRIGHT_YEAR = 2026;

export type LegalDocumentKind = "license" | "notices" | "plugins";

export const LEGAL_DOCUMENT_TITLES = {
  license: "about.license",
  notices: "about.thirdParty",
  plugins: "about.plugins",
} as const satisfies Record<LegalDocumentKind, string>;

export async function loadLegalDocumentText(kind: LegalDocumentKind): Promise<string>
{
  if (kind === "license") {
    return LICENSE_TEXT;
  }

  if (kind === "plugins") {
    return pluginsText;
  }

  const notices = await import("../../../../THIRD_PARTY_NOTICES.txt?raw");

  return notices.default;
}
