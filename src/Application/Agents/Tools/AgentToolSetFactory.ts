import type { AgentProjectResources } from "../Interfaces/AgentProjectResources";
import type { MusicToolSetDependencies } from "../Interfaces/MusicToolSetDependencies";
import type { NoDawBoundTool } from "../Interfaces/NoDawBoundTool";
import type { NoDawToolDefinition } from "../Interfaces/NoDawToolDefinition";
import { MusicToolContext } from "../Models/MusicToolContext";
import { StudioReadinessGate } from "../Models/StudioReadinessGate";
import { AddProjectFileTool } from "./Files/AddProjectFileTool";
import { ReadProjectFileTool } from "./Files/ReadProjectFileTool";
import { AskQuestionTool } from "./Inquiries/AskQuestionTool";
import { OfferSoundsTool } from "./Inquiries/OfferSoundsTool";
import { AddControlsTool } from "./Music/AddControlsTool";
import { AutomateTool } from "./Music/AutomateTool";
import { BrowseSoundsTool } from "./Music/BrowseSoundsTool";
import { DuplicateTracksTool } from "./Music/DuplicateTracksTool";
import { EditTrackTool } from "./Music/EditTrackTool";
import { ExportTool } from "./Music/ExportTool";
import { ExportToProjectTool } from "./Music/ExportToProjectTool";
import { FindSoundsTool } from "./Music/FindSoundsTool";
import { GetSongTool } from "./Music/GetSongTool";
import { ListenTool } from "./Music/ListenTool";
import { MakeSfxTool } from "./Music/MakeSfxTool";
import { MakeTemplateTool } from "./Music/MakeTemplateTool";
import { MakeVariantsTool } from "./Music/MakeVariantsTool";
import { ReadTrackTool } from "./Music/ReadTrackTool";
import { RemoveTracksTool } from "./Music/RemoveTracksTool";
import { RenderSfxTool } from "./Music/RenderSfxTool";
import { SetEffectsTool } from "./Music/SetEffectsTool";
import { SetMixTool } from "./Music/SetMixTool";
import { SetSongTool } from "./Music/SetSongTool";
import { SetSoundTool } from "./Music/SetSoundTool";
import { SongsTool } from "./Music/SongsTool";
import { StyleCardTool } from "./Music/StyleCardTool";
import { WriteSfxTool } from "./Music/WriteSfxTool";
import { WriteTracksTool } from "./Music/WriteTracksTool";
import { LoadSkillTool } from "./Skills/LoadSkillTool";
import { ReadSkillResourceTool } from "./Skills/ReadSkillResourceTool";
import { ContentTool } from "./Studio/ContentTool";
import { ExportSongsTool } from "./Studio/ExportSongsTool";
import { GearTool } from "./Studio/GearTool";
import { LibrariesTool } from "./Studio/LibrariesTool";
import { NewProjectTool } from "./Studio/NewProjectTool";
import { OpenProjectTool } from "./Studio/OpenProjectTool";
import { PluginsTool } from "./Studio/PluginsTool";
import { ProjectInstructionsTool } from "./Studio/ProjectInstructionsTool";
import { SaveProjectTool } from "./Studio/SaveProjectTool";
import { StudioTool } from "./Studio/StudioTool";

export class AgentToolSetFactory
{
  static definitions(): readonly NoDawToolDefinition[]
  {
    return [
      GetSongTool.definition,
      SongsTool.definition,
      ReadTrackTool.definition,
      ReadProjectFileTool.definition,
      FindSoundsTool.definition,
      BrowseSoundsTool.definition,
      StyleCardTool.definition,
      ListenTool.definition,
      SetSongTool.definition,
      WriteTracksTool.definition,
      EditTrackTool.definition,
      RemoveTracksTool.definition,
      DuplicateTracksTool.definition,
      SetSoundTool.definition,
      SetMixTool.definition,
      AutomateTool.definition,
      SetEffectsTool.definition,
      AddControlsTool.definition,
      MakeVariantsTool.definition,
      WriteSfxTool.definition,
      RenderSfxTool.definition,
      MakeSfxTool.definition,
      MakeTemplateTool.definition,
      LibrariesTool.definition,
      GearTool.definition,
      PluginsTool.definition,
      ExportSongsTool.definition,
      ContentTool.definition,
      StudioTool.definition,
      ProjectInstructionsTool.definition,
      LoadSkillTool.definition,
      ReadSkillResourceTool.definition,
      ExportTool.definition,
      ExportToProjectTool.definition,
      NewProjectTool.definition,
      OpenProjectTool.definition,
      SaveProjectTool.definition,
      AddProjectFileTool.definition,
      AskQuestionTool.definition,
      OfferSoundsTool.definition,
    ];
  }

  static create(dependencies: MusicToolSetDependencies): readonly NoDawBoundTool[]
  {
    const context = new MusicToolContext(dependencies);

    return StudioReadinessGate.wrap([...AgentToolSetFactory.shared(context, dependencies), ...AgentToolSetFactory.inquiryTools(context, dependencies)], dependencies.studio, dependencies.projectFiles);
  }

  static createForMcp(dependencies: MusicToolSetDependencies): readonly NoDawBoundTool[]
  {
    const context = new MusicToolContext(dependencies);

    return StudioReadinessGate.wrap(
      [
        ...AgentToolSetFactory.shared(context, dependencies),
        ExportTool.bind(context),
        ExportToProjectTool.bind(context, dependencies),
        NewProjectTool.bind(dependencies),
        OpenProjectTool.bind(dependencies),
        SaveProjectTool.bind(dependencies),
        AddProjectFileTool.bind(dependencies),
      ],
      dependencies.studio,
      dependencies.projectFiles,
    );
  }

  private static shared(context: MusicToolContext, dependencies: MusicToolSetDependencies): readonly NoDawBoundTool[]
  {
    return [
      GetSongTool.bind(context),
      SongsTool.bind(context, dependencies.studio),
      ReadTrackTool.bind(context),
      ReadProjectFileTool.bind(dependencies),
      FindSoundsTool.bind(context),
      BrowseSoundsTool.bind(context),
      StyleCardTool.bind(),
      ListenTool.bind(context),
      SetSongTool.bind(context),
      WriteTracksTool.bind(context),
      EditTrackTool.bind(context),
      RemoveTracksTool.bind(context),
      DuplicateTracksTool.bind(context),
      SetSoundTool.bind(context),
      SetMixTool.bind(context),
      AutomateTool.bind(context),
      SetEffectsTool.bind(context),
      AddControlsTool.bind(context),
      MakeVariantsTool.bind(context),
      WriteSfxTool.bind(context),
      MakeSfxTool.bind(context),
      MakeTemplateTool.bind(context),
      LibrariesTool.bind(dependencies),
      GearTool.bind(dependencies),
      PluginsTool.bind(dependencies),
      ExportSongsTool.bind(dependencies),
      RenderSfxTool.bind(context, dependencies),
      ContentTool.bind(dependencies),
      StudioTool.bind(dependencies),
      ProjectInstructionsTool.bind(dependencies),
      ...AgentToolSetFactory.skillTools(dependencies.resources ?? null),
    ];
  }

  private static skillTools(resources: AgentProjectResources | null): readonly NoDawBoundTool[]
  {
    return resources === null || resources.skills.length === 0 ? [] : [LoadSkillTool.bind(resources), ReadSkillResourceTool.bind(resources)];
  }

  private static inquiryTools(context: MusicToolContext, dependencies: MusicToolSetDependencies): readonly NoDawBoundTool[]
  {
    const interactions = dependencies.resources?.interactions;
    const inquiries = dependencies.inquiries;

    if (interactions === undefined || inquiries === undefined) {
      return [];
    }

    return [...(interactions.questions ? [AskQuestionTool.bind(inquiries)] : []), ...(interactions.soundChoices ? [OfferSoundsTool.bind(context, inquiries)] : [])];
  }
}
