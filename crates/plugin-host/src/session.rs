use std::io::Write;
use std::path::Path;
use std::sync::mpsc::{sync_channel, Receiver, RecvTimeoutError, SyncSender};

use base64::Engine as _;
use nodaw_plugin_ipc::client::{Answer, Request};
use nodaw_plugin_ipc::control::{
    read_line_bounded, Command, Notice, Outgoing, Reply, StateFileFormat, NOTICE_QUEUE,
    STATE_FILE_LIMIT,
};

use crate::hosted::Hosted;
use crate::vendor_presets;

enum Incoming {
    Request(Request),
    Invalid(String),
    Closed,
}

pub fn run(mut out: Box<dyn Write>) -> Result<(), String> {
    let incoming = read_stdin();
    let (notices, notice_queue) = sync_channel(NOTICE_QUEUE);
    let mut loaded: Option<Box<dyn Hosted>> = None;

    loop {
        match crate::main_loop::next(&incoming) {
            Ok(Incoming::Request(request)) => {
                let shutdown = matches!(request.command, Command::Shutdown);
                let reply = handle(&mut loaded, request.command, &notices)
                    .unwrap_or_else(|message| Reply::Error { message });

                write_line(
                    &mut out,
                    &Answer {
                        request: request.request,
                        reply,
                    },
                );

                if shutdown {
                    break;
                }
            }
            Ok(Incoming::Invalid(message)) => write_line(
                &mut out,
                &Outgoing::Notice(Notice::Log {
                    severity: "error".into(),
                    message,
                }),
            ),
            Ok(Incoming::Closed) | Err(RecvTimeoutError::Disconnected) => break,
            Err(RecvTimeoutError::Timeout) => {}
        }

        if let Some(loaded) = loaded.as_mut() {
            loaded.service();
        }

        for notice in notice_queue.try_iter() {
            write_line(&mut out, &Outgoing::Notice(notice));
        }
    }

    if let Some(mut loaded) = loaded {
        loaded.close_gui();
        let _ = loaded.deactivate();
        std::mem::forget(loaded);
    }

    Ok(())
}

fn read_stdin() -> Receiver<Incoming> {
    let (sender, receiver) = sync_channel(16);
    let waker = crate::main_loop::waker();

    std::thread::spawn(move || {
        let mut stdin = std::io::stdin().lock();

        while let Some(Ok(line)) = read_line_bounded(&mut stdin) {
            let message = match serde_json::from_str::<Request>(&line) {
                Ok(request) => Incoming::Request(request),
                Err(error) => Incoming::Invalid(format!("invalid command: {error}")),
            };

            if sender.send(message).is_err() {
                return;
            }

            waker.wake();
        }

        let _ = sender.send(Incoming::Closed);
        waker.wake();
    });

    receiver
}

fn write_line(stdout: &mut Box<dyn Write>, value: &impl serde::Serialize) {
    if let Ok(text) = serde_json::to_string(value) {
        let _ = writeln!(stdout, "{text}");
        let _ = stdout.flush();
    }
}

pub fn is_vst3(path: &Path) -> bool {
    path.ancestors().any(|part| {
        part.extension()
            .is_some_and(|extension| extension.eq_ignore_ascii_case("vst3"))
    })
}

fn handle(
    loaded: &mut Option<Box<dyn Hosted>>,
    command: Command,
    notices: &SyncSender<Notice>,
) -> Result<Reply, String> {
    if let Command::Load {
        path,
        plugin_id,
        sample_rate,
        max_block,
        ring,
    } = command
    {
        if loaded.is_some() {
            return Err("a plugin is already loaded in this helper".into());
        }

        let load = crate::clap_plugin::Load {
            path: Path::new(&path),
            plugin_id: &plugin_id,
            sample_rate,
            max_block: max_block.min(nodaw_plugin_ipc::ring::MAX_BLOCK as u32),
            ring: Path::new(&ring),
            notices,
        };
        let mut plugin: Box<dyn Hosted> = if is_vst3(load.path) {
            Box::new(crate::vst3::Vst3Plugin::load(&load)?)
        } else {
            Box::new(crate::clap_plugin::ClapPlugin::load(&load)?)
        };
        let info = plugin.loaded();

        *loaded = Some(plugin);

        return Ok(Reply::Loaded {
            latency: info.latency,
            tail: None,
            params: info.params,
            name: info.name,
            vendor: info.vendor,
        });
    }

    if let Command::Shutdown = command {
        if let Some(loaded) = loaded.as_mut() {
            loaded.close_gui();
            loaded.deactivate()?;
        }

        return Ok(Reply::Ok);
    }

    let loaded = loaded.as_mut().ok_or("no plugin is loaded")?;

    match command {
        Command::Activate => loaded.activate().map(|_| Reply::Ok),
        Command::Deactivate => loaded.deactivate().map(|_| Reply::Ok),
        Command::SetOffline { offline } => loaded.set_offline(offline).map(|_| Reply::Ok),
        Command::SetState { state } => {
            let bytes = base64::engine::general_purpose::STANDARD
                .decode(state)
                .map_err(|error| format!("state: {error}"))?;

            loaded.set_state(&bytes).map(|_| Reply::Ok)
        }
        Command::GetState => loaded.get_state().map(|state| Reply::State {
            state: state.map(|bytes| base64::engine::general_purpose::STANDARD.encode(bytes)),
        }),
        Command::LoadPreset {
            file: Some(file),
            key: Some(key),
        } if StateFileFormat::from_key(&key).is_some() => {
            load_state_file(loaded.as_mut(), &file, &key).map(|_| Reply::Ok)
        }
        Command::LoadPreset { file, key } => loaded
            .load_preset(file.as_deref(), key.as_deref())
            .map(|_| Reply::Ok),
        Command::SetParam { id, value } => loaded.set_param(id, value).map(|_| Reply::Ok),
        Command::GetParams => Ok(Reply::Params {
            params: loaded.params(),
        }),
        Command::DescribeParams => Ok(Reply::Described {
            params: loaded.describe_params(),
            pages: loaded.param_pages(),
        }),
        Command::ParamFromText { id, text } => Ok(Reply::ParamValue {
            value: loaded.param_from_text(id, &text),
        }),
        Command::ParamToText { id, value } => Ok(Reply::ParamText {
            text: loaded.param_to_text(id, value),
        }),
        Command::GetInfo => {
            let (latency, tail) = loaded.info();

            Ok(Reply::Info { latency, tail })
        }
        Command::Reset => {
            loaded.reset();

            Ok(Reply::Ok)
        }
        Command::OpenGui { title } => {
            loaded.close_gui();

            loaded
                .open_gui(&title)
                .map(|floating| Reply::Gui { floating })
        }
        Command::CloseGui => {
            loaded.close_gui();

            Ok(Reply::Ok)
        }
        Command::GetKeyswitches => Ok(Reply::Keyswitches {
            keyswitches: loaded.keyswitches(),
        }),
        Command::Load { .. } | Command::Shutdown => unreachable!("handled above"),
    }
}

fn load_state_file(loaded: &mut dyn Hosted, file: &str, key: &str) -> Result<(), String> {
    let format = StateFileFormat::from_key(key).ok_or("unknown preset format")?;
    let size = std::fs::metadata(file)
        .map_err(|error| format!("cannot read the preset: {error}"))?
        .len();

    if size > STATE_FILE_LIMIT {
        return Err("the preset file is too large".into());
    }

    let bytes = std::fs::read(file).map_err(|error| format!("cannot read the preset: {error}"))?;
    let state = vendor_presets::state(format, &bytes)?;

    loaded.load_state_file(&state)
}
