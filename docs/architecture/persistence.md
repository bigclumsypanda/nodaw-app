# Persistence (SQLite)

SQLite is a local index and metadata store, never the canonical copy of a project. Canonical project data lives in `.nodaw` files ([projects-and-songs.md](projects-and-songs.md)); credentials live only in the native secure store ([credentials.md](credentials.md)). A degraded database must not prevent opening or saving a project.

## What it holds

- The derived `project_files` index, recents, preferences, project-keyed chats (`chat_sessions`, `chat_messages`, `chat_tool_events`) and raster attachment sources, and public provider/model metadata (`provider_profiles`, `provider_models`, `provider_model_cache`).
- The libraries every project shares: `agent_library` (skills and remote MCP servers), `sound_effects`, `plugin_library_sounds`, `plugin_articulation_maps`.
- Derived plugin tables (`plugin_index_plugins`, `plugin_index_presets`) and the assistant's activity log (`assistant_activity`).
- No vector documents, packs, frames or thumbnails: the index carries nothing from NoSVG.
- Project agent instructions, skills and resources and portable remote MCP configuration are file-backed adapters under `Application/Projects/ProjectFiles`; they do not live in SQLite. MCP settings store only secure-store references.
- The project file service handles canonical saves and recovery; metadata snapshots support Undo/Redo of project metadata.

## Layout

- `DatabaseServiceFactory` (`Application/Persistence/Database`) composes typed repositories over `DatabasePort`. Views read the service through the persistence context; components never run raw SQL or import Tauri.
- Folders: `Database/`, `Repositories/`, `Models/`, `Migrations/` (`MigrationRunner`), `Paths/`, `Config/` (migrations), `Errors/`, `Interfaces/`, `Types/`.
- Native `db.transaction` supplies atomic multi-statement operations rather than treating a plugin connection pool as one transaction.

## Migrations

- The SQLite schema is append-only (`src/Application/Persistence/Config/Migrations.ts`): new `version: N + 1` steps only, never an edit of a shipped step. Each step is recorded in `schema_migrations`.
- Project config, stored preferences, chat records and secure-store entries keep a read path for the previous shape.
- NoSVG data is not migrated.
