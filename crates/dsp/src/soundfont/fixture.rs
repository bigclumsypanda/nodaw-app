pub const FIXTURE_SOUNDFONT_PATH: &str = "fixture/tone.sf2";

const GEN_INITIAL_FILTER_FC: u16 = 8;
const GEN_INITIAL_FILTER_Q: u16 = 9;
const GEN_RELEASE_VOL_ENV: u16 = 38;
const SOURCE_VELOCITY: u16 = 2;
const GEN_INSTRUMENT: u16 = 41;
const GEN_KEY_RANGE: u16 = 43;
const GEN_SAMPLE_ID: u16 = 53;
const GEN_SAMPLE_MODES: u16 = 54;
const SAMPLE_PADDING: usize = 46;
const TONE_RATE: u32 = 44_000;
const TONE_FRAMES: usize = 2_000;
const NOISE_FRAMES: usize = 4_800;

pub fn fixture_soundfont() -> Vec<u8> {
    let tone: Vec<i16> = (0..TONE_FRAMES)
        .map(|index| (libm::sinf(core::f32::consts::TAU * index as f32 / 100.0) * 12_000.0) as i16)
        .collect();
    let mut state = 0x1234_5678u32;
    let noise: Vec<i16> = (0..NOISE_FRAMES)
        .map(|index| {
            state = state.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);

            let decay = 1.0 - index as f32 / NOISE_FRAMES as f32;

            ((state >> 16) as i16 as f32 * 0.4 * decay * decay) as i16
        })
        .collect();
    let noise_start = TONE_FRAMES + SAMPLE_PADDING;
    let mut samples = Vec::with_capacity(noise_start + NOISE_FRAMES + SAMPLE_PADDING);

    samples.extend_from_slice(&tone);
    samples.resize(noise_start, 0);
    samples.extend_from_slice(&noise);
    samples.resize(noise_start + NOISE_FRAMES + SAMPLE_PADDING, 0);

    let info = list(
        b"INFO",
        &[
            chunk(b"ifil", &[2, 0, 1, 0]),
            chunk(b"isng", b"EMU8000\0"),
            chunk(b"INAM", b"NoDAW fixture\0"),
        ],
    );
    let smpl: Vec<u8> = samples
        .iter()
        .flat_map(|sample| sample.to_le_bytes())
        .collect();
    let sdta = list(b"sdta", &[chunk(b"smpl", &smpl)]);
    let pdta = list(b"pdta", &parameters(noise_start as u32));
    let mut body = b"sfbk".to_vec();

    body.extend(info);
    body.extend(sdta);
    body.extend(pdta);

    chunk(b"RIFF", &body)
}

fn parameters(noise_start: u32) -> Vec<Vec<u8>> {
    let mut phdr = Vec::new();

    preset_header(&mut phdr, "Tone", 0, 0, 0);
    preset_header(&mut phdr, "Filtered", 1, 0, 1);
    preset_header(&mut phdr, "Kit", 0, 128, 2);
    preset_header(&mut phdr, "EOP", 0, 0, 3);

    let pbag = words(&[0, 0, 1, 0, 2, 0, 3, 0]);
    let pgen = words(&[
        GEN_INSTRUMENT,
        0,
        GEN_INSTRUMENT,
        2,
        GEN_INSTRUMENT,
        1,
        0,
        0,
    ]);
    let mut inst = Vec::new();

    named(&mut inst, "Tone");
    inst.extend(0u16.to_le_bytes());
    named(&mut inst, "Kit");
    inst.extend(1u16.to_le_bytes());
    named(&mut inst, "Filtered");
    inst.extend(2u16.to_le_bytes());
    named(&mut inst, "EOI");
    inst.extend(3u16.to_le_bytes());

    let ibag = words(&[0, 0, 4, 0, 7, 0, 12, 2]);
    let igen = words(&[
        GEN_KEY_RANGE,
        127 << 8,
        GEN_SAMPLE_MODES,
        1,
        GEN_RELEASE_VOL_ENV,
        (-2_786i16) as u16,
        GEN_SAMPLE_ID,
        0,
        GEN_KEY_RANGE,
        35 | (81 << 8),
        GEN_RELEASE_VOL_ENV,
        (-3_600i16) as u16,
        GEN_SAMPLE_ID,
        1,
        GEN_KEY_RANGE,
        127 << 8,
        GEN_SAMPLE_MODES,
        1,
        GEN_INITIAL_FILTER_FC,
        6_237,
        GEN_INITIAL_FILTER_Q,
        50,
        GEN_SAMPLE_ID,
        0,
        0,
        0,
    ]);
    let imod = words(&[
        SOURCE_VELOCITY,
        GEN_INITIAL_FILTER_FC,
        6_000,
        0,
        0,
        SOURCE_VELOCITY,
        GEN_INITIAL_FILTER_Q,
        (-400i16) as u16,
        0,
        0,
        0,
        0,
        0,
        0,
        0,
    ]);
    let mut shdr = Vec::new();

    sample_header(
        &mut shdr,
        "Tone",
        [0, TONE_FRAMES as u32, 1_000, 1_100],
        TONE_RATE,
        69,
    );
    sample_header(
        &mut shdr,
        "Noise",
        [
            noise_start,
            noise_start + NOISE_FRAMES as u32,
            noise_start,
            noise_start + NOISE_FRAMES as u32,
        ],
        48_000,
        60,
    );
    sample_header(&mut shdr, "EOS", [0; 4], 0, 0);

    vec![
        chunk(b"phdr", &phdr),
        chunk(b"pbag", &pbag),
        chunk(b"pmod", &[0; 10]),
        chunk(b"pgen", &pgen),
        chunk(b"inst", &inst),
        chunk(b"ibag", &ibag),
        chunk(b"imod", &imod),
        chunk(b"igen", &igen),
        chunk(b"shdr", &shdr),
    ]
}

fn preset_header(out: &mut Vec<u8>, name: &str, program: u16, bank: u16, bag: u16) {
    named(out, name);
    out.extend(program.to_le_bytes());
    out.extend(bank.to_le_bytes());
    out.extend(bag.to_le_bytes());
    out.extend([0u8; 12]);
}

fn sample_header(out: &mut Vec<u8>, name: &str, frames: [u32; 4], rate: u32, root_key: u8) {
    named(out, name);

    for value in frames {
        out.extend(value.to_le_bytes());
    }

    out.extend(rate.to_le_bytes());
    out.push(root_key);
    out.push(0);
    out.extend(0u16.to_le_bytes());
    out.extend(u16::from(rate != 0).to_le_bytes());
}

fn named(out: &mut Vec<u8>, name: &str) {
    let mut field = [0u8; 20];

    field[..name.len()].copy_from_slice(name.as_bytes());
    out.extend(field);
}

fn words(values: &[u16]) -> Vec<u8> {
    values
        .iter()
        .flat_map(|value| value.to_le_bytes())
        .collect()
}

fn chunk(id: &[u8; 4], data: &[u8]) -> Vec<u8> {
    let mut out = id.to_vec();

    out.extend((data.len() as u32).to_le_bytes());
    out.extend_from_slice(data);

    if data.len() % 2 == 1 {
        out.push(0);
    }

    out
}

fn list(kind: &[u8; 4], chunks: &[Vec<u8>]) -> Vec<u8> {
    let mut body = kind.to_vec();

    for part in chunks {
        body.extend_from_slice(part);
    }

    chunk(b"LIST", &body)
}
