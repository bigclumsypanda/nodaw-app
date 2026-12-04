use std::path::PathBuf;
use std::time::{Duration, Instant};

use nodaw_plugin_ipc::client::{default_ring_dir, Helper};
use nodaw_plugin_ipc::control::{Command, Notice, Reply};
use nodaw_plugin_ipc::ring::{BlockRequest, Transport};

const BLOCK: usize = 256;

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let [file, id, rest @ ..] = args.as_slice() else {
        return Err("usage: editor <plugin file> <plugin id> [--seconds 10] [--preset <file>] [--key <preset key>]".into());
    };
    let option = |name: &str| {
        rest.iter()
            .position(|arg| arg == name)
            .and_then(|index| rest.get(index + 1))
    };
    let seconds: u64 = option("--seconds")
        .and_then(|text| text.parse().ok())
        .unwrap_or(10);
    let binary = std::env::current_exe()?
        .parent()
        .and_then(|dir| dir.parent())
        .map(|dir| dir.join("nodaw-plugin-host"))
        .ok_or("no helper next to the example")?;
    let mut helper = Helper::spawn_for(&binary, &default_ring_dir(), &PathBuf::from(file))?;

    helper.load(&PathBuf::from(file), id, Duration::from_secs(60))?;

    if option("--preset").is_some() || option("--key").is_some() {
        helper.request(
            Command::LoadPreset {
                file: option("--preset").cloned(),
                key: option("--key").cloned(),
            },
            Duration::from_secs(30),
        )?;
    }

    helper.request(Command::Activate, Duration::from_secs(10))?;

    let opened = Instant::now();
    let reply = helper.request(
        Command::OpenGui {
            title: format!("NoDAW editor check — {id}"),
        },
        Duration::from_secs(30),
    )?;

    println!(
        "openGui: {reply:?} after {} ms",
        opened.elapsed().as_millis()
    );

    if !matches!(reply, Reply::Gui { .. }) {
        return Err("the editor did not open".into());
    }

    let started = Instant::now();
    let period = Duration::from_secs_f64(BLOCK as f64 / 48_000.0);
    let mut seq = 0u32;
    let mut closed = false;
    let (mut left, mut right) = (vec![0.0f32; BLOCK], vec![0.0f32; BLOCK]);

    while started.elapsed() < Duration::from_secs(seconds) && !closed {
        let silence = vec![0.0f32; BLOCK];

        helper.ring_mut().publish(&BlockRequest {
            seq,
            position: u64::from(seq) * BLOCK as u64,
            frames: BLOCK,
            transport: Transport::default(),
            events: &[],
            input: Some((&silence, &silence)),
        });
        std::thread::sleep(period);
        helper.ring_mut().collect(seq, &mut left, &mut right);
        seq += 1;

        for notice in helper.notices() {
            closed |= matches!(notice, Notice::GuiClosed);
            println!("{notice:?}");
        }
    }

    if !closed {
        println!(
            "closeGui: {:?}",
            helper.request(Command::CloseGui, Duration::from_secs(10))?
        );
    }

    println!("shutdown: {:?}", helper.shutdown(Duration::from_secs(10)));

    Ok(())
}
