pub mod container;
pub mod error;
pub mod project;
pub mod workspace_files;

pub const MAX_ARCHIVE_BYTES: usize = 1024 * 1024 * 1024;
pub const MAX_ENTRY_COUNT: usize = 1
    + MAX_SONGS
    + MAX_SOUNDS
    + MAX_SAMPLES
    + MAX_PINNED
    + MAX_PLUGIN_SOUNDS
    + MAX_PLUGIN_STATES
    + MAX_FROZEN
    + 2 * MAX_WORKSPACE_FILES;
pub const MAX_TOTAL_UNCOMPRESSED: usize = 1024 * 1024 * 1024;
pub const MAX_TEXT_ENTRY_BYTES: usize = 8 * 1024 * 1024;
pub const MAX_BINARY_ENTRY_BYTES: usize = 256 * 1024 * 1024;
pub const MAX_ENTRY_NAME_BYTES: usize = 255;
pub const MAX_ENTRY_DEPTH: usize = 3;
pub const MAX_SONGS: usize = 128;
pub const MAX_SCORE_CHARS: usize = 200_000;
pub const MAX_SOUNDS: usize = 512;
pub const MAX_SAMPLES: usize = 256;
pub const MAX_PINNED: usize = 32;
pub const MAX_PLUGIN_SOUNDS: usize = 256;
pub const MAX_PLUGIN_STATES: usize = 256;
pub const MAX_FROZEN: usize = 64;
pub const MAX_PLUGIN_SOUND_BYTES: usize = 64 * 1024;
pub const MAX_PLUGIN_STATE_BYTES: usize = 12 * 1024 * 1024;
pub const MAX_PLUGIN_STATE_TOTAL: usize = 64 * 1024 * 1024;
pub const MAX_WORKSPACE_FILES: usize = 128;
pub const MAX_WORKSPACE_FILE_BYTES: usize = workspace_files::MAX_FILE_BYTES;
pub const MAX_WORKSPACE_FILES_TOTAL: usize = 512 * 1024 * 1024;
pub const MAX_ANALYSIS_BYTES: usize = 8 * 1024 * 1024;
