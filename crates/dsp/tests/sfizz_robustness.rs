#![cfg(feature = "sfizz")]

use std::path::Path;

use nodaw_dsp::plan::Articulation;
use nodaw_dsp::sampler::sfizz::SfizzInstrument;
use nodaw_dsp::sampler::SamplerMode;
use nodaw_dsp::traits::{Instrument, SplitEvent, SplitEventKind};

const BASE_SFZ: &str = r#"
#define $KEY 60
<control> default_path=samples/ set_cc1=64
<global> ampeg_attack=0.002 ampeg_release=0.2 volume=-3
<group> lovel=1 hivel=127 seq_length=2
<region> sample=tone.wav key=$KEY loop_mode=loop_continuous loop_start=100 loop_end=4000 seq_position=1 fil_type=lpf_2p cutoff=2000 resonance=3
<region> sample=tone.wav lokey=40 hikey=80 pitch_keycenter=60 seq_position=2 eq1_freq=800 eq1_gain=6 lfo1_freq=5 lfo1_pitch=20 amp_velcurve_64=0.3
<region> sample=hit.wav key=38 trigger=attack offset=10 end=2000 amp_veltrack=100 xfin_locc1=0 xfin_hicc1=127
<region> sample=tone.wav key=62 trigger=release rt_decay=6 tune=-12 transpose=1
"#;

struct Lcg(u64);

impl Lcg {
    fn next(&mut self) -> u64 {
        self.0 = self
            .0
            .wrapping_mul(6_364_136_223_846_793_005)
            .wrapping_add(1_442_695_040_888_963_407);

        self.0 >> 33
    }

    fn below(&mut self, limit: usize) -> usize {
        (self.next() % limit.max(1) as u64) as usize
    }
}

fn wav(frames: usize, frequency: f32) -> Vec<u8> {
    let mut cursor = std::io::Cursor::new(Vec::new());
    let spec = hound::WavSpec {
        channels: 1,
        sample_rate: 48_000,
        bits_per_sample: 16,
        sample_format: hound::SampleFormat::Int,
    };
    let mut writer = hound::WavWriter::new(&mut cursor, spec).expect("wav");

    for index in 0..frames {
        let value =
            libm::sinf(index as f32 / 48_000.0 * frequency * core::f32::consts::TAU) * 12_000.0;

        writer.write_sample(value as i16).expect("sample");
    }

    writer.finalize().expect("finalize");

    cursor.into_inner()
}

const EXTREMES: [&str; 10] = [
    "99999999999999999999",
    "-99999999999999999999",
    "1e308",
    "-1e308",
    "nan",
    "inf",
    "",
    "-2147483648",
    "0.0000000000000000001",
    "$UNDEFINED",
];

const JUNK: [&str; 10] = [
    "<",
    "<region",
    "<>",
    "<<region>>",
    "<control> default_path=",
    "#define $KEY",
    "#include \"\"",
    "sample=",
    "=",
    "<curve> v000=1 v127=",
];

const OPCODES: [&str; 12] = [
    "key",
    "lokey",
    "hivel",
    "loop_start",
    "loop_end",
    "offset",
    "end",
    "cutoff",
    "resonance",
    "lfo1_freq",
    "seq_length",
    "amp_velcurve_127",
];

fn mutate_sfz(random: &mut Lcg) -> String {
    let mut text = BASE_SFZ.as_bytes().to_vec();

    for _ in 0..1 + random.below(4) {
        let at = random.below(text.len());

        match random.below(6) {
            0 => text[at] = random.below(256) as u8,
            1 => text.truncate(at),
            2 => text
                .splice(
                    at..at,
                    format!(
                        " {}={} ",
                        OPCODES[random.below(OPCODES.len())],
                        EXTREMES[random.below(EXTREMES.len())]
                    )
                    .into_bytes(),
                )
                .for_each(drop),
            3 => text
                .splice(
                    at..at,
                    format!(" {} ", JUNK[random.below(JUNK.len())]).into_bytes(),
                )
                .for_each(drop),
            4 => {
                let end = (at + 1 + random.below(40)).min(text.len());
                let slice = text[at..end].to_vec();

                for _ in 0..random.below(200) {
                    text.extend_from_slice(&slice);
                }
            }
            _ => text
                .splice(
                    at..at,
                    format!(" opcode_{}={} ", random.next(), random.next()).into_bytes(),
                )
                .for_each(drop),
        }
    }

    String::from_utf8_lossy(&text).into_owned()
}

fn mutate_wav(random: &mut Lcg) -> Vec<u8> {
    let mut bytes = wav(4_800, 440.0);
    let put16 = |bytes: &mut Vec<u8>, at: usize, value: u16| {
        bytes[at..at + 2].copy_from_slice(&value.to_le_bytes())
    };
    let put32 = |bytes: &mut Vec<u8>, at: usize, value: u32| {
        bytes[at..at + 4].copy_from_slice(&value.to_le_bytes())
    };

    match random.below(9) {
        0 => put16(&mut bytes, 22, [0, 7, 255, u16::MAX][random.below(4)]),
        1 => put32(&mut bytes, 24, [0, 1, 7, u32::MAX][random.below(4)]),
        2 => put16(&mut bytes, 34, [0, 1, 7, 13, 64, u16::MAX][random.below(6)]),
        3 => put16(&mut bytes, 20, [0, 2, 3, 0xFFFE, u16::MAX][random.below(5)]),
        4 => put16(&mut bytes, 32, 0),
        5 => put32(&mut bytes, 40, [u32::MAX, 0x7FFF_FFFF, 1][random.below(3)]),
        6 => put32(&mut bytes, 16, [0, 2, u32::MAX][random.below(3)]),
        7 => bytes.truncate(random.below(64)),
        _ => {
            for _ in 0..1 + random.below(16) {
                let at = random.below(bytes.len());

                bytes[at] = random.below(256) as u8;
            }
        }
    }

    bytes
}

fn write_manifest(pack: &Path, files: &[&str]) {
    let entries: Vec<serde_json::Value> = files
        .iter()
        .map(|name| serde_json::json!({ "path": name, "bytes": std::fs::metadata(pack.join(name)).expect("file").len() }))
        .collect();

    std::fs::write(
        pack.join("pack.json"),
        serde_json::json!({ "files": entries }).to_string(),
    )
    .expect("manifest");
}

fn note(frame: usize, pitch: u8, velocity: u8) -> SplitEvent {
    SplitEvent {
        frame,
        kind: SplitEventKind::NoteOn {
            id: u64::from(pitch),
            pitch,
            velocity,
            articulation: Articulation::Normal,
            glide: false,
        },
    }
}

fn exercise(root: &Path, case: &str) {
    if std::env::var("SFIZZ_ROBUSTNESS_ONLY").is_ok_and(|only| only != case) {
        return;
    }

    let Ok(mut voice) = SfizzInstrument::load_with_mode(
        &root.join("pack/test.sfz"),
        root,
        48_000.0,
        SamplerMode::Export,
        0.0,
    ) else {
        return;
    };
    let events = [
        note(0, 60, 100),
        note(10, 38, 127),
        note(20, 62, 1),
        SplitEvent {
            frame: 30,
            kind: SplitEventKind::Control {
                controller: 1,
                value: 127,
            },
        },
        SplitEvent {
            frame: 40,
            kind: SplitEventKind::PitchBend { semitones: 2.0 },
        },
        SplitEvent {
            frame: 200,
            kind: SplitEventKind::NoteOff { id: 60, pitch: 60 },
        },
        SplitEvent {
            frame: 210,
            kind: SplitEventKind::NoteOff { id: 62, pitch: 62 },
        },
    ];
    let mut block = vec![0.0f32; 512 * 2];

    for index in 0..40 {
        voice.render(if index == 0 { &events } else { &[] }, &mut block, 48_000.0);

        assert!(
            block.iter().all(|sample| sample.is_finite()),
            "{case}: non-finite output"
        );
    }
}

fn case(root: &Path, sfz: &str, tone: &[u8], hit: &[u8]) {
    let pack = root.join("pack");
    let samples = pack.join("samples");

    std::fs::create_dir_all(&samples).expect("pack");
    std::fs::write(pack.join("test.sfz"), sfz).expect("sfz");
    std::fs::write(samples.join("tone.wav"), tone).expect("tone");
    std::fs::write(samples.join("hit.wav"), hit).expect("hit");
    write_manifest(&pack, &["test.sfz", "samples/tone.wav", "samples/hit.wav"]);
}

#[test]
fn the_base_fixture_loads_and_plays() {
    let root = tempfile::tempdir().expect("root");

    case(
        root.path(),
        BASE_SFZ,
        &wav(4_800, 440.0),
        &wav(2_400, 220.0),
    );

    assert!(SfizzInstrument::load_with_mode(
        &root.path().join("pack/test.sfz"),
        root.path(),
        48_000.0,
        SamplerMode::Export,
        0.0
    )
    .is_ok());
    exercise(root.path(), "base");
}

#[test]
fn malformed_sfz_text_never_crashes_the_sampler() {
    let mut random = Lcg(0x5F12_0084);
    let tone = wav(4_800, 440.0);
    let hit = wav(2_400, 220.0);

    for index in 0..2_000 {
        let root = tempfile::tempdir().expect("root");
        let sfz = mutate_sfz(&mut random);

        if std::env::var("SFIZZ_ROBUSTNESS_DUMP").is_ok() {
            eprintln!("=== sfz case {index}\n{sfz}");
        }

        case(root.path(), &sfz, &tone, &hit);
        exercise(root.path(), &format!("sfz case {index}"));
    }
}

#[test]
fn malformed_sample_headers_never_crash_the_sampler() {
    let mut random = Lcg(0xA0D1_0084);

    for index in 0..1_500 {
        let root = tempfile::tempdir().expect("root");
        let tone = mutate_wav(&mut random);
        let hit = mutate_wav(&mut random);

        if std::env::var("SFIZZ_ROBUSTNESS_DUMP").is_ok() {
            eprintln!(
                "=== wav case {index} tone {:?} hit {:?}",
                &tone[..tone.len().min(44)],
                &hit[..hit.len().min(44)]
            );
        }

        case(root.path(), BASE_SFZ, &tone, &hit);
        exercise(root.path(), &format!("wav case {index}"));
    }
}

#[test]
fn foreign_bytes_named_as_audio_are_refused_or_silent() {
    let mut random = Lcg(0xF1AC_0084);
    let root = tempfile::tempdir().expect("root");
    let pack = root.path().join("pack");

    std::fs::create_dir_all(pack.join("samples")).expect("pack");

    for (index, extension) in ["flac", "ogg", "wav", "aiff"]
        .iter()
        .cycle()
        .take(40)
        .enumerate()
    {
        let junk: Vec<u8> = (0..random.below(4_096))
            .map(|_| random.below(256) as u8)
            .collect();
        let name = format!("samples/junk.{extension}");

        std::fs::write(pack.join(&name), &junk).expect("junk");
        std::fs::write(
            pack.join("test.sfz"),
            format!("<region> sample=samples/junk.{extension} key=60\n"),
        )
        .expect("sfz");
        write_manifest(&pack, &["test.sfz", &name]);
        exercise(root.path(), &format!("junk {extension} {index}"));
    }
}
