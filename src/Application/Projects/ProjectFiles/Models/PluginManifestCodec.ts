import { DocumentStoreError } from "@/Application/Errors/DocumentStoreError";
import { PLUGIN_ID_PATTERN } from "@/Domain/Music/Score/Config/ScorePatterns";
import { PROJECT_LIMITS } from "@/Domain/Project/Config/ProjectLimits";
import type { ProjectFrozenStem } from "@/Domain/Project/Types/ProjectFrozenStem";
import type { ProjectPluginLock } from "@/Domain/Project/Types/ProjectPluginLock";
import type { ProjectPortability } from "@/Domain/Project/Types/ProjectPortability";

import { ProjectFieldReader } from "./ProjectFieldReader";

export class PluginManifestCodec
{
  static readPlugins(value: unknown): ProjectPluginLock[]
  {
    if (value === undefined) {
      return [];
    }

    return ProjectFieldReader.array(value, PROJECT_LIMITS.maxPluginLocks).map((entry) => {
      const lock = ProjectFieldReader.object(entry, ["id", "version", "vendor", "name", "format"]);
      const id = ProjectFieldReader.text(lock["id"], 128);

      const format = lock["format"];

      if (!PLUGIN_ID_PATTERN.test(id) || (format !== "clap" && format !== "vst3")) {
        throw new DocumentStoreError("schema_error", "invalid plugin lock entry");
      }

      return {
        id,
        version: ProjectFieldReader.text(lock["version"], PROJECT_LIMITS.maxPluginTextLength),
        vendor: ProjectFieldReader.text(lock["vendor"], PROJECT_LIMITS.maxPluginTextLength),
        name: ProjectFieldReader.text(lock["name"], PROJECT_LIMITS.maxPluginTextLength),
        format,
      };
    });
  }

  static readFrozen(value: unknown): ProjectFrozenStem[]
  {
    if (value === undefined) {
      return [];
    }

    return ProjectFieldReader.array(value, PROJECT_LIMITS.maxFrozenStems).map((entry) => {
      const stem = ProjectFieldReader.object(entry, ["track", "hash", "fingerprint", "frames"]);
      const hash = ProjectFieldReader.text(stem["hash"], 64);
      const fingerprint = ProjectFieldReader.text(stem["fingerprint"], 64);

      if (!/^[0-9a-f]{64}$/u.test(hash) || !/^[0-9a-f]{1,64}$/u.test(fingerprint)) {
        throw new DocumentStoreError("schema_error", "invalid frozen stem entry");
      }

      return { track: ProjectFieldReader.text(stem["track"], 128), hash, fingerprint, frames: ProjectFieldReader.integer(stem["frames"]) };
    });
  }

  static readPortable(value: unknown): ProjectPortability
  {
    if (value === undefined) {
      return "full";
    }

    const settings = ProjectFieldReader.object(value, ["portable"]);

    if (settings["portable"] !== "small" && settings["portable"] !== "full") {
      throw new DocumentStoreError("schema_error", "settings.portable is small or full");
    }

    return settings["portable"];
  }
}
