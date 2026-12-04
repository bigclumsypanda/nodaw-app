use std::env;
use std::fs;
use std::path::{Path, PathBuf};

const ALGORITHMS: [&str; 13] = [
    "ToTape9",
    "Tube2",
    "Galactic3",
    "FireAmp",
    "Cabs2",
    "Verbity2",
    "kCathedral5",
    "kPlate140",
    "GrindAmp",
    "LeadAmp",
    "BassAmp",
    "Vibrato",
    "Channel9",
];
const CLOUDSEED_SOURCES: [&str; 2] = ["DSP/Biquad.cpp", "DSP/RandomBuffer.cpp"];
// `TEST` selects portable C++ over the module's ARM assembly.
const EURORACK_SOURCES: [&str; 23] = [
    "rings/dsp/part.cc",
    "rings/dsp/resonator.cc",
    "rings/dsp/string.cc",
    "rings/dsp/fm_voice.cc",
    "rings/resources.cc",
    "elements/dsp/part.cc",
    "elements/dsp/voice.cc",
    "elements/dsp/exciter.cc",
    "elements/dsp/resonator.cc",
    "elements/dsp/string.cc",
    "elements/dsp/tube.cc",
    "elements/dsp/multistage_envelope.cc",
    "elements/dsp/ominous_voice.cc",
    "elements/resources.cc",
    "clouds/dsp/granular_processor.cc",
    "clouds/dsp/correlator.cc",
    "clouds/dsp/mu_law.cc",
    "clouds/dsp/pvoc/frame_transformation.cc",
    "clouds/dsp/pvoc/phase_vocoder.cc",
    "clouds/dsp/pvoc/stft.cc",
    "clouds/resources.cc",
    "stmlib/dsp/units.cc",
    "stmlib/dsp/atan.cc",
];
const C_ALLOCATORS: [&str; 4] = ["malloc(", "calloc(", "realloc(", "free("];

fn refuse_c_allocation(path: &Path) {
    let text =
        fs::read_to_string(path).unwrap_or_else(|error| panic!("{}: {error}", path.display()));

    for allocator in C_ALLOCATORS {
        let calls = text.match_indices(allocator).any(|(at, _)| {
            let before = text[..at].chars().next_back();
            let after = text[at + allocator.len()..].chars().next();
            let member_or_name =
                before.is_some_and(|c| c.is_alphanumeric() || c == '_' || c == '.' || c == '>');

            !member_or_name && after != Some(')')
        });

        assert!(
            !calls,
            "{} calls {allocator}: the allocation guard cannot see it",
            path.display()
        );
    }
}

fn main() {
    let root = PathBuf::from(env::var("CARGO_MANIFEST_DIR").expect("manifest dir"));
    let vendor = root.join("vendor/airwin2rack/src");
    let cloudseed = root.join("vendor/cloudseed");
    let prelude = root.join("native/nodaw_fx_prelude.h");
    let msvc = env::var("CARGO_CFG_TARGET_ENV").is_ok_and(|value| value == "msvc");
    let mut sources = vec![vendor.join("airwin_consolidated_base.cpp")];

    for name in ALGORITHMS {
        sources.push(vendor.join(format!("autogen_airwin/{name}.cpp")));
        sources.push(vendor.join(format!("autogen_airwin/{name}Proc.cpp")));
    }

    let cloudseed_sources: Vec<PathBuf> = CLOUDSEED_SOURCES
        .iter()
        .map(|source| cloudseed.join(source))
        .collect();

    for source in sources.iter().chain(&cloudseed_sources) {
        refuse_c_allocation(source);
    }

    for entry in fs::read_dir(cloudseed.join("DSP"))
        .expect("cloudseed dir")
        .flatten()
    {
        refuse_c_allocation(&entry.path());
    }

    let forced = |build: &mut cc::Build| {
        if msvc {
            build
                .flag(format!("/FI{}", prelude.display()))
                .flag("/bigobj");
        } else {
            build
                .flag("-include")
                .flag(prelude.to_str().expect("prelude path"));
        }
    };

    let mut native = cc::Build::new();

    native
        .cpp(true)
        .std("c++17")
        .include(&vendor)
        .include(&cloudseed)
        .define("_USE_MATH_DEFINES", None)
        .warnings(false)
        .files(&sources)
        .file(root.join("native/nodaw_aw_shim.cpp"))
        .file(root.join("native/nodaw_fx_common.cpp"));
    forced(&mut native);

    if env::var("CARGO_FEATURE_ALLOC_GUARD").is_ok() {
        native.define("NODAW_FX_ALLOC_GUARD", None);
    }

    // CloudSeed gets no forced prelude: it names local variables `rand`, so it calls nodaw_fx_rand() directly.
    let mut cloudseed_build = cc::Build::new();

    cloudseed_build
        .cpp(true)
        .std("c++17")
        .include(&cloudseed)
        .define("_USE_MATH_DEFINES", None)
        .define("BUFFER_SIZE", "1024")
        .define("MAX_STR_SIZE", "32")
        .warnings(false)
        .files(&cloudseed_sources)
        .file(root.join("native/nodaw_cs_shim.cpp"));

    if env::var("CARGO_FEATURE_ALLOC_GUARD").is_ok() {
        cloudseed_build.define("NODAW_FX_ALLOC_GUARD", None);
    }

    let eurorack = root.join("vendor/eurorack");
    let eurorack_sources: Vec<PathBuf> = EURORACK_SOURCES
        .iter()
        .map(|source| eurorack.join(source))
        .chain([eurorack.join("stmlib/utils/random.cc")])
        .collect();

    for source in &eurorack_sources {
        refuse_c_allocation(source);
    }

    let mut eurorack_build = cc::Build::new();

    eurorack_build
        .cpp(true)
        .std("c++17")
        .include(&eurorack)
        .include(root.join("native"))
        .define("TEST", None)
        .define("_USE_MATH_DEFINES", None)
        .warnings(false)
        .files(&eurorack_sources)
        .file(root.join("native/nodaw_rings_shim.cpp"))
        .file(root.join("native/nodaw_elements_shim.cpp"))
        .file(root.join("native/nodaw_clouds_shim.cpp"));

    if msvc {
        eurorack_build.flag(format!(
            "/FI{}",
            root.join("native/nodaw_eurorack_msvc.h").display()
        ));
    }

    if env::var("CARGO_FEATURE_ALLOC_GUARD").is_ok() {
        eurorack_build.define("NODAW_FX_ALLOC_GUARD", None);
    }

    let stretch = root.join("vendor/signalsmith-stretch");
    let mut stretch_build = cc::Build::new();

    stretch_build
        .cpp(true)
        .std("c++17")
        .include(&stretch)
        .opt_level(2)
        .define("_USE_MATH_DEFINES", None)
        .warnings(false)
        .file(root.join("native/nodaw_stretch_shim.cpp"));

    let mut objects = native.compile_intermediates();

    objects.extend(cloudseed_build.compile_intermediates());
    objects.extend(eurorack_build.compile_intermediates());
    objects.extend(stretch_build.compile_intermediates());
    cc::Build::new()
        .cpp(true)
        .objects(&objects)
        .compile("nodaw_fx");

    println!("cargo:rerun-if-changed=build.rs");
    println!("cargo:rerun-if-changed=native");

    for entry in fs::read_dir(vendor.join("autogen_airwin"))
        .expect("vendor dir")
        .flatten()
    {
        println!("cargo:rerun-if-changed={}", entry.path().display());
    }

    println!(
        "cargo:rerun-if-changed={}",
        vendor.join("airwin_consolidated_base.cpp").display()
    );
    println!(
        "cargo:rerun-if-changed={}",
        vendor.join("airwin_consolidated_base.h").display()
    );

    println!(
        "cargo:rerun-if-changed={}",
        cloudseed.join("Parameters.h").display()
    );
    println!("cargo:rerun-if-changed={}", eurorack.display());
    println!("cargo:rerun-if-changed={}", stretch.display());

    for entry in fs::read_dir(cloudseed.join("DSP"))
        .expect("cloudseed dir")
        .flatten()
    {
        println!("cargo:rerun-if-changed={}", entry.path().display());
    }
}
