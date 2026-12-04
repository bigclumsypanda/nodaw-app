use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

use base64::Engine as _;
use nodaw_plugin_ipc::control::{Command, ParamInfo, ParamValue, Reply};

use super::hub::PluginHub;
use super::instance::Instance;
use super::states;
use super::stream::Mode;

static EDITOR_OPEN: AtomicBool = AtomicBool::new(false);

pub fn editor_open() -> bool {
    EDITOR_OPEN.load(Ordering::Relaxed)
}

pub(super) fn refresh_editor_open(hub: &PluginHub) {
    let open = hub.instances().iter().any(|instance| {
        instance.mode == Mode::Live
            && !instance.crashed()
            && instance.editor_open.load(Ordering::Acquire)
    });

    EDITOR_OPEN.store(open, Ordering::Relaxed);
}

#[derive(Clone, Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LiveCapture {
    pub state_sha256: Option<String>,
    pub state_base64: Option<String>,
    pub params: Vec<ParamValue>,
    pub infos: Vec<ParamInfo>,
    pub changed: Vec<u32>,
    pub state_changed: bool,
}

#[derive(Clone, Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LiveSnapshot {
    pub state_sha256: Option<String>,
    pub params: Vec<ParamValue>,
}

fn playing(hub: &PluginHub, node: &str) -> Result<Arc<Instance>, String> {
    hub.instances()
        .into_iter()
        .filter(|instance| {
            instance.mode == Mode::Live
                && !instance.crashed()
                && instance.node().as_deref() == Some(node)
        })
        .max_by_key(|instance| (instance.editor_open.load(Ordering::Acquire), instance.id))
        .ok_or_else(|| {
            "the plugin is not running on this track; play the song once to start it".into()
        })
}

fn request(instance: &Instance, command: Command) -> Result<Reply, String> {
    let timeout = match command {
        Command::OpenGui { .. } | Command::GetState => instance.timeouts.load,
        _ => instance.timeouts.command,
    };

    instance
        .control
        .lock()
        .expect("control")
        .request(command, timeout)
        .map_err(|error| error.to_string())
}

pub fn open_editor(hub: &PluginHub, node: &str, title: &str) -> Result<bool, String> {
    let instance = playing(hub, node)?;

    *instance.edits.lock().expect("edits") = Default::default();

    match request(
        &instance,
        Command::OpenGui {
            title: title.chars().take(200).collect(),
        },
    )? {
        Reply::Gui { floating } => {
            instance.editor_open.store(true, Ordering::Release);
            EDITOR_OPEN.store(true, Ordering::Relaxed);

            Ok(floating)
        }
        Reply::Error { message } => Err(message),
        other => Err(format!("unexpected reply {other:?}")),
    }
}

pub fn close_editor(hub: &PluginHub, node: &str) -> Result<(), String> {
    let Ok(instance) = playing(hub, node) else {
        return Ok(());
    };

    instance.editor_open.store(false, Ordering::Release);
    request(&instance, Command::CloseGui).map(|_| ())
}

pub fn capture_live(hub: &PluginHub, node: &str, closing: bool) -> Result<LiveCapture, String> {
    let instance = playing(hub, node)?;
    let edits = std::mem::take(&mut *instance.edits.lock().expect("edits"));
    let mut state = None;

    if edits.state || closing {
        if let Reply::State {
            state: Some(encoded),
        } = request(&instance, Command::GetState)?
        {
            let bytes = base64::engine::general_purpose::STANDARD
                .decode(&encoded)
                .map_err(|error| error.to_string())?;
            let sha256 = states::hash(&bytes);

            if edits.state || adopted(&instance).as_deref() != Some(sha256.as_str()) {
                hub.states().register(&sha256, bytes)?;
                adopt(&instance, &sha256);
                state = Some((sha256, encoded));
            }
        }
    }

    let params = match request(&instance, Command::GetParams)? {
        Reply::Params { params } => params,
        other => return Err(format!("unexpected reply {other:?}")),
    };
    let infos = match request(&instance, Command::DescribeParams)? {
        Reply::Described { params, .. } => params,
        other => return Err(format!("unexpected reply {other:?}")),
    };
    if state.is_some() {
        let mut baseline: Vec<(u32, f64)> =
            params.iter().map(|param| (param.id, param.value)).collect();

        baseline.sort_by_key(|(id, _)| *id);
        *instance.baseline.lock().expect("baseline") = baseline;
    }

    let (state_sha256, state_base64) = state.unzip();

    Ok(LiveCapture {
        state_changed: state_sha256.is_some(),
        state_sha256,
        state_base64,
        params,
        infos,
        changed: edits.params.into_iter().collect(),
    })
}

pub fn snapshot_live(hub: &PluginHub, node: &str) -> Result<LiveSnapshot, String> {
    let instance = playing(hub, node)?;
    let state = match request(&instance, Command::GetState)? {
        Reply::State {
            state: Some(encoded),
        } => {
            let bytes = base64::engine::general_purpose::STANDARD
                .decode(&encoded)
                .map_err(|error| error.to_string())?;
            let sha256 = states::hash(&bytes);

            hub.states().register(&sha256, bytes)?;

            Some(sha256)
        }
        _ => None,
    };
    let params = match request(&instance, Command::GetParams)? {
        Reply::Params { params } => params,
        other => return Err(format!("unexpected reply {other:?}")),
    };

    Ok(LiveSnapshot {
        state_sha256: state,
        params,
    })
}

fn adopted(instance: &Instance) -> Option<String> {
    let identity = instance.identity.lock().expect("identity");

    serde_json::from_str::<serde_json::Value>(&identity)
        .ok()?
        .get("state")?
        .as_str()
        .map(str::to_owned)
}

fn adopt(instance: &Instance, sha256: &str) {
    let mut identity = instance.identity.lock().expect("identity");

    if let Ok(mut value) = serde_json::from_str::<serde_json::Value>(&identity) {
        value["state"] = serde_json::json!(sha256);
        value["preset"] = serde_json::Value::Null;
        *identity = value.to_string();
    }
}

pub fn live_keyswitches(
    hub: &PluginHub,
    node: &str,
    plugin_id: &str,
) -> Option<Result<Vec<nodaw_plugin_ipc::control::KeyswitchInfo>, String>> {
    let instance = playing(hub, node)
        .ok()
        .filter(|instance| instance.plugin_id == plugin_id)?;

    Some(match request(&instance, Command::GetKeyswitches) {
        Ok(Reply::Keyswitches { keyswitches }) => Ok(keyswitches),
        Ok(other) => Err(format!("unexpected reply to getKeyswitches: {other:?}")),
        Err(error) => Err(error),
    })
}
