import type { ProjectAgentChoice } from "../Interfaces/ProjectAgentChoice";

export class ProjectAgentChoices
{
  static enabled(choices: readonly ProjectAgentChoice[], id: string, name: string, fallback: boolean): boolean
  {
    return ProjectAgentChoices.find(choices, id, name)?.enabled ?? fallback;
  }

  static with(choices: readonly ProjectAgentChoice[], id: string, name: string, enabled: boolean): readonly ProjectAgentChoice[]
  {
    const previous = ProjectAgentChoices.find(choices, id, name);

    return [...choices.filter((choice) => choice !== previous), { id, name, enabled }];
  }

  private static find(choices: readonly ProjectAgentChoice[], id: string, name: string): ProjectAgentChoice | undefined
  {
    return choices.find((choice) => choice.id === id) ?? choices.find((choice) => choice.name === name);
  }
}
