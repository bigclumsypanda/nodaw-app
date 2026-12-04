use std::sync::OnceLock;

#[derive(Clone, Debug, PartialEq, serde::Serialize)]
#[serde(rename_all = "camelCase", tag = "kind")]
pub enum PluginEvent {
    Edited {
        node: String,
    },
    EditorClosed {
        node: String,
    },
    ScanProgress {
        done: usize,
        total: usize,
    },
    SfzProgress {
        done: usize,
        total: usize,
    },
    Starting {
        node: String,
        plugin: String,
        name: Option<String>,
        stage: StartStage,
    },
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub enum StartStage {
    Launching,
    Restoring,
    Ready,
}

type Sink = Box<dyn Fn(PluginEvent) + Send + Sync>;

static SINK: OnceLock<Sink> = OnceLock::new();

pub fn set_sink(sink: impl Fn(PluginEvent) + Send + Sync + 'static) {
    let _ = SINK.set(Box::new(sink));
}

pub fn emit(event: PluginEvent) {
    if let Some(sink) = SINK.get() {
        sink(event);
    }
}
