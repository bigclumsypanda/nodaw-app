import type { DatabasePort } from "@/Application/Ports/Interfaces/DatabasePort";
import type { SqlRow } from "@/Application/Ports/Types/SqlRow";

import { CREATE_STATEMENT_PATTERN, CREATE_TABLE_NAME_PATTERN, CURRENT_SCHEMA_VERSION, MIGRATIONS, SCHEMA_MIGRATIONS_BOOTSTRAP_SQL } from "../Config/Migrations";
import type { MigrationOutcome } from "../Interfaces/MigrationOutcome";

export class MigrationRunner
{
  static async run(port: DatabasePort): Promise<MigrationOutcome>
  {
    await port.execute(SCHEMA_MIGRATIONS_BOOTSTRAP_SQL);

    const rows = await port.select("SELECT version FROM schema_migrations ORDER BY version ASC");
    const appliedVersions = rows.map(MigrationRunner.parseVersion);
    const maxApplied = appliedVersions.length > 0 ? Math.max(...appliedVersions) : 0;

    if (maxApplied > CURRENT_SCHEMA_VERSION) {
      return {
        status: "future",
        schemaVersion: maxApplied,
        applied: [],
        detail: `database schema version ${maxApplied} is newer than this build supports `
          + `(current ${CURRENT_SCHEMA_VERSION}); refusing to downgrade. The index is `
          + "read-only until the app is upgraded; artwork is unaffected.",
      };
    }

    const expected = MIGRATIONS.map((migration) => migration.version).filter((version) => version <= maxApplied);
    const hasDuplicates = new Set(appliedVersions).size !== appliedVersions.length;

    const lengthsMatch = appliedVersions.length === expected.length;
    const orderMatches = appliedVersions.every((version, index) => version === expected[index]);
    const hasGap = !lengthsMatch || !orderMatches;

    if (hasDuplicates || hasGap) {
      return {
        status: "failed",
        schemaVersion: maxApplied,
        applied: [],
        detail: `schema_migrations is inconsistent (recorded: [${appliedVersions.join(", ")}], `
          + `expected prefix: [${expected.join(", ")}]); refusing to auto-repair. `
          + "The index can be rebuilt from filesystem discovery; artwork is unaffected.",
      };
    }

    await MigrationRunner.reapplyDriftedBaselines(port, maxApplied);

    const pending = MIGRATIONS.filter((migration) => migration.version > maxApplied);
    const applied: number[] = [];

    for (const migration of pending) {
      // Migration and bookkeeping row in one transaction: a crash leaves the database at the previous version.
      await port.runTransaction([
        ...migration.up,
        {
          sql: "INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)",
          params: [migration.version, migration.name, MigrationRunner.nowIso()],
        },
      ]);

      applied.push(migration.version);
    }

    return { status: "ok", schemaVersion: CURRENT_SCHEMA_VERSION, applied };
  }

  private static async reapplyDriftedBaselines(port: DatabasePort, maxApplied: number): Promise<void>
  {
    const rows = await port.select("SELECT version, name FROM schema_migrations ORDER BY version ASC");
    const recordedNames = new Map(rows.map((row) => [MigrationRunner.parseVersion(row), String(row["name"])]));

    for (const migration of MIGRATIONS) {
      const isApplied = migration.version <= maxApplied;
      const hasDrifted = isApplied && recordedNames.get(migration.version) !== migration.name;

      if (!hasDrifted) {
        continue;
      }

      const dropped = [...(migration.derivedTables ?? []), ...(await MigrationRunner.undeclaredTables(port))];

      await port.runTransaction([
        ...dropped.map((table) => ({ sql: `DROP TABLE IF EXISTS ${table}` })),
        ...migration.up.map((statement) => ({ ...statement, sql: statement.sql.replace(CREATE_STATEMENT_PATTERN, "$1 IF NOT EXISTS") })),
        { sql: "UPDATE schema_migrations SET name = ? WHERE version = ?", params: [migration.name, migration.version] },
      ]);
    }
  }

  private static async undeclaredTables(port: DatabasePort): Promise<readonly string[]>
  {
    const declared = new Set([
      "schema_migrations",
      ...MIGRATIONS.flatMap((migration) => migration.up.flatMap((step) => [...step.sql.matchAll(CREATE_TABLE_NAME_PATTERN)].map((match) => match[1] ?? ""))),
    ]);

    const rows = await port.select("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY rowid DESC");

    return rows.map((row) => String(row["name"])).filter((name) => !declared.has(name));
  }

  private static nowIso(): string
  {
    return new Date().toISOString();
  }

  private static parseVersion(this: void, row: SqlRow): number
  {
    return Number(row["version"]);
  }
}
