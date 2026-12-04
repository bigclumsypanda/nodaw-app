import type { ContentInventory } from "../Interfaces/ContentInventory";
import type { DependencyIssue } from "../Types/DependencyIssue";
import type { ProjectDependencyLock } from "../Types/ProjectDependencyLock";

export class DependencyReport
{
  static missing(lock: readonly ProjectDependencyLock[], inventory: ContentInventory): DependencyIssue[]
  {
    const issues: DependencyIssue[] = [];

    for (const dependency of lock) {
      const installed = inventory.lookup(dependency.id);

      if (installed === null) {
        issues.push({ id: dependency.id, expectedVersion: dependency.version, expectedHash: dependency.hash, state: "missing" });

        continue;
      }

      if (installed.version !== dependency.version) {
        issues.push({ id: dependency.id, expectedVersion: dependency.version, expectedHash: dependency.hash, state: "version-mismatch" });

        continue;
      }

      if (dependency.hash !== "" && installed.hash !== "" && installed.hash !== dependency.hash) {
        issues.push({ id: dependency.id, expectedVersion: dependency.version, expectedHash: dependency.hash, state: "hash-mismatch" });
      }
    }

    return issues;
  }

  static isSatisfied(lock: readonly ProjectDependencyLock[], inventory: ContentInventory): boolean
  {
    return DependencyReport.missing(lock, inventory).length === 0;
  }
}
