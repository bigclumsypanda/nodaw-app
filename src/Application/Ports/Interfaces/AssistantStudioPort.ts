export interface AssistantLocations
{
  readonly platform: "linux" | "windows" | "macos";
  readonly libraries: string;
  readonly exports: string;
  readonly content: string | null;
  readonly clap: string | null;
  readonly vst3: string | null;
}

export interface AssistantLibraryCandidate
{
  readonly path: string;
  readonly kind: "folder" | "file";
  readonly format: "sfz" | "sf2" | "decent" | "multisample" | "drumgizmo" | "archive";
  readonly name: string;
}

export interface AssistantStudioPort
{
  assistantLocations(): Promise<AssistantLocations>;
  assistantLibraryCandidates(folder?: string): Promise<readonly AssistantLibraryCandidate[]>;
}
