use std::path::Path;
use std::sync::OnceLock;

use ort::session::Session;

pub fn init_runtime(path: &Path) -> Result<(), String> {
    static INIT: OnceLock<Result<(), String>> = OnceLock::new();

    INIT.get_or_init(|| {
        let builder = ort::init_from(path).map_err(|error| {
            format!("cannot load ONNX Runtime from {}: {error}", path.display())
        })?;

        builder.with_name("nodaw-models").commit();

        Ok(())
    })
    .clone()
}

pub fn session(path: &Path, threads: usize) -> Result<Session, String> {
    let fail = |error: &dyn std::fmt::Display| format!("cannot load {}: {error}", path.display());
    let builder = Session::builder().map_err(|error| fail(&error))?;
    let mut builder = builder
        .with_intra_threads(threads.max(1))
        .map_err(|error| fail(&error))?;

    builder.commit_from_file(path).map_err(|error| fail(&error))
}

pub fn lean_session(path: &Path, threads: usize) -> Result<Session, String> {
    let fail = |error: &dyn std::fmt::Display| format!("cannot load {}: {error}", path.display());
    let builder = Session::builder().map_err(|error| fail(&error))?;
    let cpu = ort::ep::CPU::default().with_arena_allocator(false).build();
    let mut builder = builder
        .with_execution_providers([cpu])
        .map_err(|error| fail(&error))?
        .with_memory_pattern(false)
        .map_err(|error| fail(&error))?
        .with_intra_threads(threads.max(1))
        .map_err(|error| fail(&error))?;

    builder.commit_from_file(path).map_err(|error| fail(&error))
}
