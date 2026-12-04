export interface GeneratedSoundClip
{
  readonly seed: number;
  readonly wavBase64: string;
  readonly frames: number;
  readonly sampleRate: number;
  readonly onsetSeconds: number;
}

export interface GeneratedSoundModel
{
  readonly packId: string;
  readonly packVersion: string;
  readonly modelId: string;
  readonly modelVersion: string;
  readonly attribution: string | null;
}

export interface GeneratedSounds
{
  readonly clips: readonly GeneratedSoundClip[];
  readonly model: GeneratedSoundModel;
  readonly runtimeVersion: string;
}

export interface SoundGenerationRequest
{
  readonly prompt: string;
  readonly seconds: number;
  readonly seeds: readonly number[];
}

export interface SoundGenerationProgress
{
  readonly done: number;
  readonly total: number;
}

export interface SoundGenerationPort
{
  generateSounds(request: SoundGenerationRequest): Promise<GeneratedSounds>;
  cancelSoundGeneration(): Promise<boolean>;
  listenForSoundGenerationProgress(listener: (progress: SoundGenerationProgress) => void): Promise<() => void>;
}
