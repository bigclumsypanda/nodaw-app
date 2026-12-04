import type { ProjectMetadata } from "../Interfaces/ProjectMetadata";
import type { SongMetadata } from "../Interfaces/SongMetadata";

export const EMPTY_SONG_METADATA: SongMetadata = { credits: {}, genre: null, year: null, isrc: null, comment: null, lyrics: null, cover: null, excluded: [] };

export const EMPTY_PROJECT_METADATA: ProjectMetadata = { authorship: true, credits: {}, album: null, genre: null, year: null, cover: null, excluded: [] };
