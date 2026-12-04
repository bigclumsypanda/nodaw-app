use std::collections::BTreeMap;
use std::path::Path;
use std::time::Duration;

use base64::Engine as _;
use nodaw_dsp::plugin::ClapPresetRef;
use nodaw_plugin_ipc::client::{Helper, HelperError, Shutdown};
use nodaw_plugin_ipc::control::{Command, KeyswitchInfo, ParamInfo, ParamPage, ParamValue, Reply};
use nodaw_plugin_ipc::timeouts::Timeouts;
use serde::{Deserialize, Serialize};

use super::hub::PluginHub;
use super::states;

const COMMAND_TIMEOUT: Duration = Duration::from_secs(10);

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CaptureRequest {
    pub plugin_id: String,
    pub file: String,
    #[serde(default)]
    pub state_ref: Option<String>,
    #[serde(default)]
    pub origin: Option<ClapPresetRef>,
    #[serde(default)]
    pub params: BTreeMap<String, f64>,
    #[serde(default)]
    pub texts: BTreeMap<String, String>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CapturedSound {
    pub state_sha256: Option<String>,
    pub state_base64: Option<String>,
    pub params: Vec<ParamValue>,
    pub infos: Vec<ParamInfo>,
    pub pages: Vec<ParamPage>,
    pub unread: Vec<u32>,
}

pub fn capture(hub: &PluginHub, request: &CaptureRequest) -> Result<CapturedSound, String> {
    let binary = hub.binary().ok_or_else(|| hub.unavailable().to_string())?;
    super::bridge::check(Path::new(&request.file))?;
    let mut helper = Helper::spawn_for(binary, hub.ring_dir(), Path::new(&request.file))
        .map_err(|error| error.to_string())?;
    let captured = run(hub, &mut helper, request);

    if helper.shutdown(COMMAND_TIMEOUT) == Shutdown::Killed {
        log::warn!("plugin {} did not stop after a capture", request.plugin_id);
    }

    captured
}

pub fn keyswitches(
    hub: &PluginHub,
    request: &CaptureRequest,
) -> Result<Vec<KeyswitchInfo>, String> {
    let binary = hub.binary().ok_or_else(|| hub.unavailable().to_string())?;
    super::bridge::check(Path::new(&request.file))?;
    let mut helper = Helper::spawn_for(binary, hub.ring_dir(), Path::new(&request.file))
        .map_err(|error| error.to_string())?;
    let listed = load(hub, &mut helper, request).and_then(|timeouts| {
        match helper
            .request(Command::GetKeyswitches, timeouts.load)
            .map_err(|error| error.to_string())?
        {
            Reply::Keyswitches { keyswitches } => Ok(keyswitches),
            other => Err(format!("unexpected reply to getKeyswitches: {other:?}")),
        }
    });

    if helper.shutdown(COMMAND_TIMEOUT) == Shutdown::Killed {
        log::warn!(
            "plugin {} did not stop after reading keyswitches",
            request.plugin_id
        );
    }

    listed
}

fn load(
    hub: &PluginHub,
    helper: &mut Helper,
    request: &CaptureRequest,
) -> Result<Timeouts, String> {
    let fail = |error: HelperError| error.to_string();
    let timeouts = Timeouts::for_file(Path::new(&request.file));

    let loaded = helper
        .load(Path::new(&request.file), &request.plugin_id, timeouts.load)
        .map_err(fail)?;
    let heavy =
        super::settle::weight(&loaded.name, &loaded.vendor, Path::new(&request.file)).heavy();

    if let Some(sha256) = &request.state_ref {
        let state = hub
            .states()
            .get(sha256)
            .ok_or_else(|| format!("plugin state {sha256} is not registered"))?;

        helper
            .request(
                Command::SetState {
                    state: base64::engine::general_purpose::STANDARD.encode(state.as_slice()),
                },
                timeouts.state_of(state.len(), heavy),
            )
            .map_err(fail)?;
    } else if let Some(origin) = &request.origin {
        helper
            .request(
                Command::LoadPreset {
                    file: origin.file.clone(),
                    key: origin.key.clone(),
                },
                timeouts.load,
            )
            .map_err(fail)?;
    }

    Ok(timeouts)
}

fn run(
    hub: &PluginHub,
    helper: &mut Helper,
    request: &CaptureRequest,
) -> Result<CapturedSound, String> {
    let fail = |error: HelperError| error.to_string();
    let timeouts = load(hub, helper, request)?;
    let listed = match helper
        .request(Command::GetParams, timeouts.command)
        .map_err(fail)?
    {
        Reply::Params { params } => params,
        other => return Err(format!("unexpected reply to getParams: {other:?}")),
    };

    for (id, value) in &request.params {
        let id: u32 = id
            .parse()
            .map_err(|_| format!("parameter id `{id}` is not numeric"))?;

        if listed.iter().any(|param| param.id == id) {
            helper
                .request(Command::SetParam { id, value: *value }, timeouts.command)
                .map_err(fail)?;
        }
    }

    let mut unread = Vec::new();
    let mut requested: Vec<(u32, f64)> = request
        .params
        .iter()
        .filter_map(|(id, value)| Some((id.parse().ok()?, *value)))
        .collect();

    for (id, text) in &request.texts {
        let id: u32 = id
            .parse()
            .map_err(|_| format!("parameter id `{id}` is not numeric"))?;

        if !listed.iter().any(|param| param.id == id) {
            unread.push(id);
            continue;
        }

        let value = match helper
            .request(
                Command::ParamFromText {
                    id,
                    text: text.clone(),
                },
                timeouts.command,
            )
            .map_err(fail)?
        {
            Reply::ParamValue { value } => value,
            other => return Err(format!("unexpected reply to paramFromText: {other:?}")),
        };

        match value {
            Some(value) => {
                helper
                    .request(Command::SetParam { id, value }, timeouts.command)
                    .map_err(fail)?;
                requested.push((id, value));
            }
            None => unread.push(id),
        }
    }

    let state = match helper
        .request(Command::GetState, timeouts.load)
        .map_err(fail)?
    {
        Reply::State { state } => state,
        other => return Err(format!("unexpected reply to getState: {other:?}")),
    };
    let params = match helper
        .request(Command::GetParams, timeouts.command)
        .map_err(fail)?
    {
        Reply::Params { params } => params,
        other => return Err(format!("unexpected reply to getParams: {other:?}")),
    };
    let (mut infos, pages) = match helper
        .request(Command::DescribeParams, timeouts.command)
        .map_err(fail)?
    {
        Reply::Described { params, pages } => (params, pages),
        other => return Err(format!("unexpected reply to describeParams: {other:?}")),
    };

    unapplied_texts(helper, timeouts.command, &mut infos, &requested)?;
    let state_sha256 = match &state {
        Some(state) => {
            let bytes = base64::engine::general_purpose::STANDARD
                .decode(state)
                .map_err(|error| error.to_string())?;
            let sha256 = states::hash(&bytes);

            hub.states().register(&sha256, bytes)?;

            Some(sha256)
        }
        None => None,
    };

    Ok(CapturedSound {
        state_sha256,
        state_base64: state,
        params,
        infos,
        pages,
        unread,
    })
}

fn unapplied_texts(
    helper: &mut Helper,
    timeout: Duration,
    infos: &mut [ParamInfo],
    requested: &[(u32, f64)],
) -> Result<(), String> {
    for (id, value) in requested {
        let Some(info) = infos.iter_mut().find(|info| info.id == *id) else {
            continue;
        };
        let tolerance = ((info.max - info.min).abs() * 1e-5).max(1e-9);

        if (info.value - value).abs() <= tolerance {
            continue;
        }

        let text = match helper
            .request(
                Command::ParamToText {
                    id: *id,
                    value: *value,
                },
                timeout,
            )
            .map_err(|error| error.to_string())?
        {
            Reply::ParamText { text } => text,
            other => return Err(format!("unexpected reply to paramToText: {other:?}")),
        };

        info.value = *value;
        info.value_text = text;
    }

    Ok(())
}
