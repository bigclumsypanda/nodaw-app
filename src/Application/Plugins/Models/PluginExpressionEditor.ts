import type { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import { SCORE_PLUGIN_SOUND_REFERENCE } from "@/Domain/Music/Score/Config/ScorePatterns";
import type { ProjectFile } from "@/Domain/Project/Interfaces/ProjectFile";
import { PluginExpressionControlRules } from "@/Domain/Project/Models/PluginExpressionControlRules";
import type { PluginExpressionControl } from "@/Domain/Project/Types/PluginExpressionControl";
import type { ProjectPluginSound } from "@/Domain/Project/Types/ProjectPluginSound";

export class PluginExpressionEditor
{
  private readonly files: ProjectFileService;

  constructor(files: ProjectFileService)
  {
    this.files = files;
  }

  private static readonly DEFAULT: PluginExpressionControl = { cc: PluginExpressionControlRules.DEFAULT_CC, fine: false };

  subscribe(listener: () => void): () => void
  {
    return this.files.subscribe(listener);
  }

  current(reference: string): PluginExpressionControl
  {
    const match = SCORE_PLUGIN_SOUND_REFERENCE.exec(reference);
    const sound = match === null ? undefined : this.files.current()?.pluginSounds.find((entry) => entry.slug === match[1] && entry.name === match[2]);

    return sound?.expression ?? PluginExpressionEditor.DEFAULT;
  }

  static edit(project: ProjectFile, reference: string, expression: PluginExpressionControl): ProjectFile | string
  {
    const problem = PluginExpressionControlRules.problem(expression);

    if (problem !== null) {
      return problem;
    }

    const match = SCORE_PLUGIN_SOUND_REFERENCE.exec(reference);
    const sound = match === null ? undefined : project.pluginSounds.find((entry) => entry.slug === match[1] && entry.name === match[2]);

    if (sound === undefined) {
      return `\`${reference}\` is not a plugin sound of this project`;
    }

    const { expression: _previous, ...rest } = sound;
    const edited: ProjectPluginSound = PluginExpressionControlRules.isDefault(expression) ? rest : { ...rest, expression: { cc: expression.cc, fine: expression.fine } };

    return { ...project, pluginSounds: project.pluginSounds.map((entry) => (entry === sound ? edited : entry)) };
  }

  set(reference: string, expression: PluginExpressionControl): void
  {
    const project = this.files.get();
    const edited = PluginExpressionEditor.edit(project, reference, expression);

    if (typeof edited === "string") {
      throw new Error(edited);
    }

    const before = project.pluginSounds.find((entry) => !edited.pluginSounds.includes(entry));

    if (before === undefined) {
      return;
    }

    this.files.update(edited, `plugin expression ${before.slug}/${before.name}`, "plugin-sound");
  }
}
