import type { PlaybackFormPart } from "@/Application/Audio/Interfaces/PlaybackFormPart";
import type { PlaybackSession } from "@/Application/Audio/Models/PlaybackSession";
import type { RenderPlan } from "@/Application/Audio/Types/RenderPlan";
import type { AnalysisPort } from "@/Application/Ports/Interfaces/AnalysisPort";
import type { ProjectFile } from "@/Domain/Project/Interfaces/ProjectFile";
import type { ContentLibrary } from "@/Views/Providers/Content/Interfaces/ContentLibrary";

export interface SongExportInput
{
  readonly analysis: AnalysisPort | undefined;
  readonly session: PlaybackSession;
  readonly content: ContentLibrary;
  readonly sounds: () => ReadonlyMap<string, string>;
  readonly exportName: string;
  readonly projectPath: string | null;
  readonly project: () => ProjectFile;
  readonly songId: string;
  readonly otherSongPlans: () => readonly { readonly id: string; readonly plan: RenderPlan }[];
  readonly projectStatus: string;
  readonly engineLoop: { readonly start: number; readonly end: number } | null;
  readonly loudnessTargetLufs: number | undefined;
  readonly manualLoudness: boolean;
  readonly parts: readonly PlaybackFormPart[];
  readonly timeSignature: { readonly numerator: number; readonly denominator: number };
}
