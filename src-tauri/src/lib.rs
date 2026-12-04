mod background;
mod commands;
mod content;
mod filesystem;
pub mod format;
mod mcp_server;
mod memory;
mod models;
mod navigation;
mod persistence;
mod playback;
mod plugin_host;
mod plugin_install;
mod realtime;
mod render;
mod render_ahead;
mod security;
mod shutdown;
mod stderr_log;
#[cfg(target_os = "macos")]
mod traffic_lights;
mod webview_frame_rate;

use std::sync::{Arc, Mutex};

use tauri::{Emitter, Manager};

use commands::analysis::analysis_listen;
use commands::app::{
    app_cpu_usage, app_database_info, app_external_open_ready, app_health, app_memory_usage,
    app_metadata, app_system_memory, queue_external_open, ExternalOpenState,
};
use commands::assistant_studio::{assistant_library_candidates, assistant_locations};
use commands::chat_attachment::chat_attachment_pick;
use commands::collect_export::collect_project_command;
use commands::content::{
    content_install, content_list, content_pick_source, content_remove, content_root,
    content_verify,
};
use commands::content_download::{
    content_cancel_download, content_demo, content_download, content_free_space, content_index,
    content_model_kinds,
};
use commands::dawproject::export_dawproject;
use commands::db::db_transaction;
use commands::diagnostics::diagnostics_export_bundle;
use commands::export::export_loop;
use commands::game_export::export_game;
use commands::gear::{
    gear_default_folder, gear_grant_folder, gear_open_folder, gear_pick_files, gear_pick_folder,
    gear_read, gear_scan,
};
use commands::listen_cancel::{analysis_cancel_listen, ListenCancels};
use commands::mcp_server::{
    mcp_server_respond, mcp_server_set_instructions, mcp_server_start, mcp_server_status,
    mcp_server_stop,
};
use commands::midi_export::export_midi;
use commands::models::{models_cancel_generate_sfx, models_generate_sfx};
use commands::music_analysis::{
    music_analysis_cancel, music_analysis_clean_status, music_analysis_get, music_analysis_request,
    music_analysis_request_clean_vocals, music_analysis_status, music_analysis_stem,
    music_analysis_stem_audio,
};
use commands::notification::{app_notify, NotificationState};
use commands::oauth::{
    oauth_await_callback, oauth_begin_callback, oauth_cancel_callback, oauth_open_external,
    OAuthLoopbackState,
};
use commands::plugin_install::{
    plugins_cancel_install, plugins_install, plugins_install_catalog, plugins_install_file,
    plugins_uninstall,
};
use commands::plugin_library::{
    plugins_library_add_sfz, plugins_library_keep, plugins_library_load, plugins_library_pick_sfz,
    plugins_library_prune,
};
use commands::plugins::{
    plugins_cancel_freeze, plugins_cancel_measure, plugins_capture_live, plugins_capture_sound,
    plugins_close_editor, plugins_describe_effect, plugins_describe_sound, plugins_folders,
    plugins_freeze_track, plugins_grant_assistant_folder, plugins_keyswitches, plugins_locations,
    plugins_macro_audibility, plugins_open_editor, plugins_pick_folder, plugins_register_states,
    plugins_reload, plugins_remove_folder, plugins_retry_blocked, plugins_scan_reports,
    plugins_set_settle, plugins_snapshot_live,
};
use commands::project_file::{
    project_file_grant_assistant, project_file_open, project_file_pick_open,
    project_file_pick_save, project_file_register_known, project_file_save,
};
use commands::project_recovery::{
    project_recovery_delete, project_recovery_list, project_recovery_open,
    project_recovery_retention, project_recovery_retire, project_recovery_write,
};
use commands::project_samples::{engine_register_project_samples, engine_release_project_samples};
use commands::reaper_export::export_reaper;
use commands::reference_audio::{analysis_measure_reference, analysis_pick_reference};
use commands::render::analysis_render_internal_image;
use commands::render_ahead::{
    render_ahead_bounce, render_ahead_cancel, render_ahead_clear, render_ahead_lease,
    render_ahead_pin, render_ahead_release, render_ahead_stored, render_ahead_usage,
};
use commands::render_export::export_render;
use commands::secure::{
    secure_delete_provider_credential, secure_get_provider_credential,
    secure_has_provider_credential, secure_read_provider_credential_record,
    secure_set_provider_credential, secure_write_provider_credential_record,
};
use commands::sfx_export::export_sfx_variants;
use commands::sfx_metrics::analysis_sfx_metrics;
use commands::song_cover::{covers_pick, covers_thumbnail};
use commands::song_export::export_song;
use commands::song_render_export::export_render_song;
use commands::songs_export::{export_cancel_songs, export_pick_folder, export_songs};
use commands::sound_bank::sounds_pick_sysex;
use commands::sound_effects::{
    sound_effects_keep_sample, sound_effects_load_sample, sound_effects_prune_samples,
};
use commands::stem_analysis::{analysis_cached_stems, analysis_cancel_stems, analysis_stems};
use commands::stems_export::export_stems;
use commands::take_clips::{
    takes_cancel_clip, takes_clip_peaks, takes_prepare_clip, takes_sources, TakeClipCancels,
};
use commands::update::{app_update_check, app_update_download, app_update_install, UpdateState};
use commands::user_libraries::{
    content_add_library, content_cancel_library_import, content_locate_library,
    content_pick_library,
};
use commands::workspace_files::{
    workspace_files_export, workspace_files_import, workspace_files_import_dropped,
    workspace_files_import_path, workspace_files_peaks, workspace_files_pick, workspace_files_read,
    DroppedPaths,
};
use filesystem::ensure_directory;
use mcp_server::bridge::{WebviewToolBridge, MCP_SERVER_REQUEST_EVENT};
use mcp_server::runtime::McpServerRuntime;
use security::path_guard::PathGuard;
use security::vault::{resolve_vault_paths, SecureVaultState};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    stderr_log::init();
    background::init_render_pool();

    let builder = tauri::Builder::default()
        // Must be the first plugin: it intercepts a second process before later plugins consume the forwarded argv.
        .plugin(tauri_plugin_single_instance::init(|app, argv, cwd| {
            focus_main_window(app);
            queue_external_open(app, argv, cwd);
        }))
        .manage(Mutex::new(ExternalOpenState::from_process()))
        .manage(OAuthLoopbackState::default())
        .manage(content::download::DownloadRegistry::default())
        .manage(models::ModelServices::default())
        .manage(models::MusicAnalysisQueue::default())
        .manage(ListenCancels::default())
        .manage(TakeClipCancels::default())
        .manage(DroppedPaths::default())
        .plugin(navigation::guard())
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::DragDrop(tauri::DragDropEvent::Drop { paths, .. }) = event {
                window.state::<DroppedPaths>().remember(paths);
            }
        })
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_sql::Builder::default().build())
        // Linux notifies via app.notify, which keeps the D-Bus connection so GNOME keeps the entry; the plugin's notify stays ungranted.
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(UpdateState::default());
    #[cfg(debug_assertions)]
    let builder = builder.plugin(tauri_plugin_mcp_bridge::init());
    let app = builder
        .setup(|app| {
            #[cfg(target_os = "macos")]
            traffic_lights::hide_native_traffic_lights(app.handle());

            if let Some(window) = app.get_webview_window("main") {
                webview_frame_rate::follow_display_rate(&window);
            }

            let app_data_dir = app.path().app_data_dir().ok();
            let app_cache_dir = app.path().app_cache_dir().ok();
            for dir in [&app_data_dir, &app_cache_dir].into_iter().flatten() {
                if let Err(error) = ensure_directory(dir) {
                    eprintln!(
                        "[nodaw] cannot create app directory {}: {error}",
                        dir.display()
                    );
                }
            }
            if let Some(cache) = &app_cache_dir {
                plugin_host::init_frozen_store(cache);
            }
            if let Some(data) = &app_data_dir {
                persistence::workspace_files::init_workspace_file_store(data);
            }
            if let Ok(resources) = app.path().resource_dir() {
                nodaw_models::runtime::set_dir(resources.join("runtimes"));
            }

            let events = app.handle().clone();

            plugin_host::set_event_sink(move |event| {
                let _ = events.emit("plugins://event", event);
            });

            let mut guard = PathGuard::new(app_data_dir.clone(), app_cache_dir);

            if let Some(data) = &app_data_dir {
                let known = security::known_projects::KnownProjects::new(data);

                known.seed_once(&data.join(commands::db::APP_DATABASE_FILE_NAME));
                guard.set_known_projects(known);
                guard.record_known_args(
                    &std::env::args_os()
                        .map(|arg| arg.to_string_lossy().into_owned())
                        .collect::<Vec<_>>(),
                    &std::env::current_dir()
                        .map(|path| path.to_string_lossy().into_owned())
                        .unwrap_or_default(),
                );
            }

            app.manage(Mutex::new(guard));

            // Official Argon2 flow so the vault key matches tauri_plugin_stronghold::kdf; the vault password never leaves Rust.
            let vault_paths = app_data_dir
                .as_deref()
                .map(resolve_vault_paths)
                .ok_or_else(|| Box::<dyn std::error::Error>::from("cannot resolve app data dir"))?;
            app.handle().plugin(
                tauri_plugin_stronghold::Builder::with_argon2(&vault_paths.salt_path).build(),
            )?;
            app.manage(SecureVaultState::default());
            app.manage(NotificationState::default());

            app.manage(playback::commands::create_service(app.handle()));

            let emitter = app.handle().clone();
            let bridge = WebviewToolBridge::new(move |request| {
                emitter
                    .emit(MCP_SERVER_REQUEST_EVENT, request)
                    .map_err(|error| format!("cannot reach the NoDAW window: {error}"))
            });
            app.manage(McpServerRuntime::new(Arc::new(bridge)));

            let metadata = app_metadata(app.handle().clone());
            println!(
                "[nodaw] native runtime ready: {} {} ({}/{})",
                metadata.name, metadata.version, metadata.platform, metadata.arch
            );

            let watchdog = app.handle().clone();
            std::thread::spawn(move || {
                std::thread::sleep(std::time::Duration::from_secs(10));

                let Some(window) = watchdog.get_webview_window("main") else {
                    return;
                };

                if window.is_visible().unwrap_or(true) {
                    return;
                }

                let _ = window.show();
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            models_generate_sfx,
            music_analysis_request,
            music_analysis_status,
            music_analysis_get,
            music_analysis_cancel,
            music_analysis_stem,
            music_analysis_stem_audio,
            takes_prepare_clip,
            takes_cancel_clip,
            takes_sources,
            takes_clip_peaks,
            music_analysis_request_clean_vocals,
            music_analysis_clean_status,
            analysis_cancel_listen,
            engine_register_project_samples,
            engine_release_project_samples,
            plugins_freeze_track,
            plugins_cancel_freeze,
            plugins_register_states,
            plugins_capture_sound,
            plugins_scan_reports,
            plugins_cancel_measure,
            plugins_open_editor,
            plugins_close_editor,
            plugins_capture_live,
            plugins_snapshot_live,
            plugins_locations,
            plugins_pick_folder,
            plugins_grant_assistant_folder,
            plugins_folders,
            plugins_remove_folder,
            gear_scan,
            gear_open_folder,
            gear_pick_files,
            gear_pick_folder,
            gear_grant_folder,
            gear_default_folder,
            gear_read,
            plugins_retry_blocked,
            plugins_install_catalog,
            plugins_install,
            plugins_cancel_install,
            plugins_uninstall,
            plugins_install_file,
            plugins_describe_effect,
            plugins_describe_sound,
            plugins_macro_audibility,
            plugins_reload,
            plugins_set_settle,
            plugins_keyswitches,
            plugins_library_keep,
            plugins_library_load,
            plugins_library_prune,
            sound_effects_keep_sample,
            sound_effects_load_sample,
            sound_effects_prune_samples,
            plugins_library_pick_sfz,
            plugins_library_add_sfz,
            models_cancel_generate_sfx,
            app_metadata,
            app_memory_usage,
            app_system_memory,
            app_cpu_usage,
            app_health,
            chat_attachment_pick,
            workspace_files_pick,
            workspace_files_import,
            workspace_files_import_dropped,
            workspace_files_import_path,
            workspace_files_read,
            workspace_files_peaks,
            workspace_files_export,
            app_database_info,
            app_external_open_ready,
            app_notify,
            app_update_check,
            app_update_download,
            app_update_install,
            analysis_render_internal_image,
            analysis_listen,
            analysis_stems,
            analysis_cancel_stems,
            analysis_cached_stems,
            render_ahead_bounce,
            render_ahead_cancel,
            render_ahead_usage,
            render_ahead_clear,
            render_ahead_lease,
            render_ahead_pin,
            render_ahead_release,
            render_ahead_stored,
            analysis_pick_reference,
            analysis_measure_reference,
            sounds_pick_sysex,
            content_root,
            content_list,
            content_pick_source,
            content_install,
            content_remove,
            content_verify,
            content_pick_library,
            content_add_library,
            assistant_locations,
            assistant_library_candidates,
            content_locate_library,
            content_cancel_library_import,
            content_index,
            content_download,
            content_cancel_download,
            content_free_space,
            content_model_kinds,
            content_demo,
            export_loop,
            export_song,
            export_songs,
            export_render_song,
            covers_pick,
            covers_thumbnail,
            export_pick_folder,
            export_cancel_songs,
            export_sfx_variants,
            export_stems,
            export_midi,
            export_game,
            collect_project_command,
            export_render,
            export_dawproject,
            export_reaper,
            analysis_sfx_metrics,
            project_file_register_known,
            project_file_pick_open,
            project_file_pick_save,
            project_file_grant_assistant,
            project_file_open,
            project_file_save,
            project_recovery_write,
            project_recovery_open,
            project_recovery_list,
            project_recovery_retire,
            project_recovery_delete,
            project_recovery_retention,
            db_transaction,
            diagnostics_export_bundle,
            secure_get_provider_credential,
            secure_has_provider_credential,
            secure_set_provider_credential,
            secure_delete_provider_credential,
            secure_read_provider_credential_record,
            secure_write_provider_credential_record,
            oauth_begin_callback,
            oauth_await_callback,
            oauth_cancel_callback,
            oauth_open_external,
            mcp_server_start,
            mcp_server_stop,
            mcp_server_status,
            mcp_server_respond,
            mcp_server_set_instructions,
            playback::commands::playback_status,
            playback::commands::playback_load_plan,
            playback::commands::playback_apply_diff,
            playback::commands::playback_apply_diffs,
            playback::commands::playback_play,
            playback::commands::playback_pause,
            playback::commands::playback_stop,
            playback::commands::playback_seek,
            playback::commands::playback_set_loop,
            playback::commands::playback_preview_note,
            playback::commands::playback_set_buffer,
            playback::commands::playback_set_quality,
            playback::commands::playback_set_spectrum_tap,
            playback::commands::playback_list_devices,
            playback::commands::playback_set_device
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application");
    // Returns the exit code instead of calling exit(), so the app ends without running exit handlers.
    let code = app.run_return(|_app_handle, _event| {});

    shutdown::finish(code);
}

fn focus_main_window(app: &tauri::AppHandle) {
    let Some(window) = app.get_webview_window("main") else {
        log::debug!("external open received before the main window was available");
        return;
    };

    let _ = window.unminimize();
    let _ = window.show();
    let _ = window.set_focus();
}
