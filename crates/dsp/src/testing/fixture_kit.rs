pub const FIXTURE_KIT_PATH: &str = "fixture-kit/kit.sfz";

pub fn register_fixture_kit() {
    use crate::sampler::library::PackFileLibrary;

    if PackFileLibrary::is_registered(FIXTURE_KIT_PATH) {
        return;
    }

    let kick = fixture_wav(9_600, |index| {
        let time = index as f32 / 48_000.0;

        libm::sinf(core::f32::consts::TAU * (50.0 + 90.0 * libm::expf(-time * 30.0)) * time)
            * libm::expf(-time * 9.0)
    });
    let mut state = 0x2545_f491u32;
    let mut hat = |seed: u32| {
        state ^= seed;

        fixture_wav(2_400, |index| {
            state ^= state << 13;
            state ^= state >> 17;
            state ^= state << 5;

            (state as f32 / u32::MAX as f32 * 2.0 - 1.0) * libm::expf(-(index as f32) / 400.0) * 0.5
        })
    };
    let (hat_a, hat_b) = (hat(1), hat(7));
    let sfz = "<region> key=36 sample=samples/k.wav loop_mode=one_shot\n\
               <region> key=42 seq_length=2 seq_position=1 sample=samples/h1.wav loop_mode=one_shot volume=-4\n\
               <region> key=42 seq_length=2 seq_position=2 sample=samples/h2.wav loop_mode=one_shot volume=-4\n";

    for (path, bytes) in [
        ("fixture-kit/samples/k.wav", kick),
        ("fixture-kit/samples/h1.wav", hat_a),
        ("fixture-kit/samples/h2.wav", hat_b),
        (FIXTURE_KIT_PATH, sfz.as_bytes().to_vec()),
    ] {
        PackFileLibrary::register(path, &bytes).expect("fixture kit file registers");
    }
}

fn fixture_wav(frames: usize, mut sample: impl FnMut(usize) -> f32) -> Vec<u8> {
    let mut bytes = std::io::Cursor::new(Vec::new());
    let spec = hound::WavSpec {
        channels: 1,
        sample_rate: 48_000,
        bits_per_sample: 16,
        sample_format: hound::SampleFormat::Int,
    };
    let mut writer = hound::WavWriter::new(&mut bytes, spec).expect("wav writer");

    for index in 0..frames {
        writer
            .write_sample((sample(index).clamp(-1.0, 1.0) * 32_000.0) as i16)
            .expect("wav sample");
    }

    writer.finalize().expect("wav finalize");

    bytes.into_inner()
}
