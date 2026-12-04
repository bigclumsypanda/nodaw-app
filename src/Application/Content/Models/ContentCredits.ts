import { LICENSE_URLS } from "@/Application/Content/Config/LicenseUrls";
import type { ContentCatalog } from "@/Application/Content/Models/ContentCatalog";
import type { ProjectDependencyLock } from "@/Domain/Project/Types/ProjectDependencyLock";

export class ContentCredits
{
  static build(dependencies: readonly ProjectDependencyLock[], catalog: ContentCatalog, generated: readonly string[] = []): string | null
  {
    const lines: string[] = [...generated.map((credit) => `Generated sounds: ${credit}`)];

    for (const dependency of dependencies) {
      const pack = catalog.pack(dependency.id);

      if (pack === null || pack.license === null) {
        continue;
      }

      const url = LICENSE_URLS[pack.license.id];
      const license = url === undefined ? pack.license.id : `${pack.license.id} (${url}), adapted for NoDAW`;

      lines.push(`${pack.name} ${pack.version} — ${license}, ${pack.license.author} — ${pack.license.source}`);
    }

    if (lines.length === 0) {
      return null;
    }

    return ["Content credits", ...lines.map((line) => `- ${line}`)].join("\n");
  }
}
