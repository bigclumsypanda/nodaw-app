// Append-only since the first public release: add new versions, never edit a shipped step.
import type { Migration } from "../Interfaces/Migration";

export const SCHEMA_MIGRATIONS_BOOTSTRAP_SQL = `
CREATE TABLE IF NOT EXISTS schema_migrations (
  version INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  applied_at TEXT NOT NULL
);
`;

export const MIGRATIONS: readonly Migration[] = [
  {
    version: 1,
    name: "baseline: project file index, project-scoped chat, providers with discovery cache, plugin index with formats, features, measuring tools and Windows bridges, plugin sound library",
    derivedTables: ["recents", "project_files", "plugin_index_presets", "plugin_index_plugins"],
    up: [
      {
        sql: `
        CREATE TABLE project_files (
          id TEXT PRIMARY KEY,
          project_id TEXT,
          file_path TEXT NOT NULL,
          file_name TEXT NOT NULL,
          content_fingerprint TEXT,
          size_bytes INTEGER,
          modified_at TEXT,
          is_missing INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          document_title TEXT,
          search_text TEXT NOT NULL DEFAULT ''
        );
      `,
      },
      { sql: `CREATE INDEX idx_project_files_project ON project_files(project_id);` },
      { sql: `CREATE INDEX idx_project_files_file_path ON project_files(file_path);` },
      { sql: `CREATE INDEX idx_project_files_search_text ON project_files(search_text);` },
      {
        sql: `
        CREATE TABLE recents (
          document_id TEXT PRIMARY KEY REFERENCES project_files(id) ON DELETE CASCADE,
          opened_at TEXT NOT NULL,
          edited_at TEXT,
          open_count INTEGER NOT NULL DEFAULT 1,
          pinned INTEGER NOT NULL DEFAULT 0
        );
      `,
      },
      { sql: `CREATE INDEX idx_recents_opened_at ON recents(opened_at DESC);` },
      {
        sql: `
        CREATE TABLE preferences (
          key TEXT PRIMARY KEY,
          value TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
      `,
      },
      {
        sql: `
        CREATE TABLE chat_sessions (
          id TEXT PRIMARY KEY,
          title TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          project_id TEXT,
          archived_scope TEXT
        );
      `,
      },
      { sql: `CREATE INDEX idx_chat_sessions_scope ON chat_sessions(project_id);` },
      {
        sql: `
        CREATE TABLE chat_messages (
          id TEXT PRIMARY KEY,
          session_id TEXT NOT NULL REFERENCES chat_sessions(id) ON DELETE CASCADE,
          role TEXT NOT NULL CHECK (role IN ('user', 'assistant', 'tool')),
          content TEXT NOT NULL,
          created_at TEXT NOT NULL
        );
      `,
      },
      { sql: `CREATE INDEX idx_chat_messages_session ON chat_messages(session_id, created_at);` },
      {
        sql: `
        CREATE TABLE chat_tool_events (
          id TEXT PRIMARY KEY,
          message_id TEXT NOT NULL REFERENCES chat_messages(id) ON DELETE CASCADE,
          tool_name TEXT NOT NULL,
          args TEXT,
          result TEXT,
          created_at TEXT NOT NULL
        );
      `,
      },
      { sql: `CREATE INDEX idx_chat_tool_events_message ON chat_tool_events(message_id);` },
      {
        sql: `
        CREATE TABLE provider_profiles (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          provider_type TEXT NOT NULL CHECK (
            provider_type IN ('openai', 'anthropic', 'google', 'codex', 'openai-compatible', 'local')
          ),
          base_url TEXT NOT NULL,
          is_default INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
      `,
      },
      {
        sql: `
        CREATE TABLE provider_models (
          id TEXT PRIMARY KEY,
          profile_id TEXT NOT NULL REFERENCES provider_profiles(id) ON DELETE CASCADE,
          model_id TEXT NOT NULL,
          display_name TEXT,
          context_window INTEGER,
          is_default INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL,
          source TEXT NOT NULL DEFAULT 'discovered',
          raw_model_id TEXT,
          discovery_status TEXT NOT NULL DEFAULT 'current',
          owner TEXT,
          metadata_json TEXT,
          capabilities_json TEXT,
          capability_source TEXT NOT NULL DEFAULT 'default',
          discovered_at TEXT,
          last_seen_at TEXT,
          automatic_capabilities_json TEXT,
          capability_overrides_json TEXT,
          capability_provenance_json TEXT,
          capability_last_verified_at TEXT,
          reasoning_json TEXT,
          UNIQUE (profile_id, model_id)
        );
      `,
      },
      { sql: `CREATE INDEX idx_provider_models_profile ON provider_models(profile_id);` },
      { sql: `CREATE INDEX idx_provider_models_discovery_status ON provider_models(profile_id, discovery_status);` },
      {
        sql: `
        CREATE UNIQUE INDEX idx_provider_profiles_one_default
        ON provider_profiles(is_default)
        WHERE is_default = 1;
      `,
      },
      {
        sql: `
        CREATE UNIQUE INDEX idx_provider_models_one_default_per_profile
        ON provider_models(profile_id)
        WHERE is_default = 1;
      `,
      },
      {
        sql: `
        CREATE TABLE plugin_index_plugins (
          id TEXT PRIMARY KEY,
          slug TEXT NOT NULL,
          name TEXT NOT NULL,
          vendor TEXT NOT NULL,
          version TEXT NOT NULL,
          format TEXT NOT NULL,
          kind TEXT NOT NULL,
          path TEXT NOT NULL,
          status TEXT NOT NULL,
          params_json TEXT NOT NULL,
          features_json TEXT NOT NULL DEFAULT '[]',
          measuring INTEGER NOT NULL DEFAULT 0,
          bridged INTEGER NOT NULL DEFAULT 0
        );
      `,
      },
      {
        sql: `
        CREATE TABLE plugin_library_sounds (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          description TEXT NOT NULL,
          plugin_id TEXT NOT NULL,
          plugin_name TEXT NOT NULL,
          plugin_version TEXT NOT NULL,
          origin_json TEXT,
          params_json TEXT NOT NULL,
          state_sha256 TEXT,
          articulations_json TEXT,
          macros_json TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
      `,
      },
      {
        sql: `
        CREATE TABLE plugin_articulation_maps (
          plugin_id TEXT PRIMARY KEY,
          map_json TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
      `,
      },
      {
        sql: `
        CREATE TABLE plugin_index_presets (
          id TEXT PRIMARY KEY,
          plugin_id TEXT NOT NULL,
          name TEXT NOT NULL,
          location TEXT,
          load_key TEXT,
          category TEXT,
          tags TEXT NOT NULL,
          creator TEXT,
          description TEXT,
          role TEXT,
          descriptors_json TEXT
        );
      `,
      },
      { sql: `CREATE INDEX idx_plugin_index_presets_plugin ON plugin_index_presets(plugin_id);` },
      {
        sql: `
        CREATE TABLE provider_model_cache (
          profile_id TEXT PRIMARY KEY REFERENCES provider_profiles(id) ON DELETE CASCADE,
          status TEXT NOT NULL DEFAULT 'never',
          last_attempted_at TEXT,
          last_refreshed_at TEXT,
          error_code TEXT,
          error_message TEXT,
          model_count INTEGER NOT NULL DEFAULT 0
        );
      `,
      },
    ],
  },
  {
    version: 2,
    name: "plugin preset measurement failures",
    up: [{ sql: `ALTER TABLE plugin_index_presets ADD COLUMN failure_json TEXT;` }],
  },
  {
    version: 3,
    name: "plugin library sound sources",
    up: [{ sql: `ALTER TABLE plugin_library_sounds ADD COLUMN source TEXT;` }],
  },
  {
    version: 4,
    name: "plugin preset file stamps",
    up: [{ sql: `ALTER TABLE plugin_index_presets ADD COLUMN file_stamp TEXT;` }],
  },
  {
    version: 5,
    name: "assistant activity log",
    up: [
      {
        sql: `
        CREATE TABLE assistant_activity (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          project_id TEXT NOT NULL,
          at TEXT NOT NULL,
          tool TEXT NOT NULL,
          summary TEXT NOT NULL
        );
        CREATE INDEX assistant_activity_project ON assistant_activity (project_id, id);
      `,
      },
    ],
  },
  {
    version: 6,
    name: "plugin effect measurements",
    up: [{ sql: `ALTER TABLE plugin_index_presets ADD COLUMN effect_json TEXT;` }],
  },
  {
    version: 7,
    name: "plugin library playable ranges",
    up: [{ sql: `ALTER TABLE plugin_library_sounds ADD COLUMN playable_range_json TEXT;` }],
  },
  {
    version: 8,
    name: "agent library",
    up: [
      {
        sql: `
        CREATE TABLE agent_library (
          id TEXT PRIMARY KEY CHECK (id = 'library'),
          document TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
      `,
      },
    ],
  },
  {
    version: 9,
    name: "sound effect library",
    up: [
      {
        sql: `
        CREATE TABLE sound_effects (
          name TEXT PRIMARY KEY,
          description TEXT NOT NULL,
          source_json TEXT NOT NULL,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
      `,
      },
    ],
  },
];

export const CURRENT_SCHEMA_VERSION: number = MIGRATIONS[MIGRATIONS.length - 1]!.version;

export const CREATE_STATEMENT_PATTERN = /(CREATE (?:UNIQUE )?(?:TABLE|INDEX))(?! IF NOT EXISTS)/gu;

export const CREATE_TABLE_NAME_PATTERN = /CREATE TABLE (?:IF NOT EXISTS )?(\w+)/gu;
