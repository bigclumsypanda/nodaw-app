use std::io::Write;

fn main() {
    std::io::stdout()
        .write_all(&nodaw_dsp::soundfont::fixture::fixture_soundfont())
        .expect("write fixture SoundFont");
}
