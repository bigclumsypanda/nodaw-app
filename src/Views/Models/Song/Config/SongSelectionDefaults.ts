import type { TrackMixState } from "@/Application/Audio/Interfaces/TrackMixState";
import type { SongSelection } from "@/Views/Models/Song/Types/SongSelection";

export const EMPTY_SONG_SELECTION: SongSelection = { part: null, parts: [], track: null, cell: null, previewVariant: null };

export const SONG_TRACK_MIX_DEFAULT: TrackMixState = Object.freeze({ mute: false, solo: false });
