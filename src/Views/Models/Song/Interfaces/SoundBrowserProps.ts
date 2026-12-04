import type { PluginTrackAssigner } from "@/Application/Plugins/Models/PluginTrackAssigner";
import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";
import type { SoundTrial } from "@/Views/Hooks/Song/Interfaces/SoundTrial";

export interface SoundBrowserProps
{
  readonly track: string;
  readonly score: Score;
  readonly sound: string;
  readonly role: string;
  readonly voices: readonly string[];
  readonly pluginPresets: PluginTrackAssigner | null;
  readonly trial: SoundTrial;
  readonly importBank: (() => void) | null;
}
