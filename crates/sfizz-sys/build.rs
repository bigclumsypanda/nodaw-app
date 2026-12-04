use std::env;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

fn run(command: &mut Command) {
    let status = command.status();

    match status {
        Ok(status) if status.success() => {}
        Ok(_) => panic!("command failed: {command:?}"),
        Err(error) => panic!("cannot run {command:?}: {error}"),
    }
}

fn main_archive(msvc: bool) -> &'static str {
    if msvc {
        "sfizz_static"
    } else {
        "sfizz"
    }
}

fn archives(libdir: &PathBuf, msvc: bool) -> (Vec<String>, Vec<String>) {
    let mut own = Vec::new();
    let mut other = Vec::new();

    for entry in fs::read_dir(libdir).expect("sfizz library dir") {
        let name = entry
            .expect("dir entry")
            .file_name()
            .to_string_lossy()
            .into_owned();

        let unix_stem = name
            .strip_prefix("lib")
            .and_then(|rest| rest.strip_suffix(".a"));
        let stem = if msvc {
            name.strip_suffix(".lib").or(unix_stem)
        } else {
            unix_stem
        };

        let Some(stem) = stem else {
            continue;
        };

        if stem == main_archive(msvc) {
            continue;
        }

        let link = if msvc {
            format!("static:+verbatim={name}")
        } else {
            format!("static={stem}")
        };

        if stem.starts_with("sfizz_") {
            own.push(link);
        } else {
            other.push(link);
        }
    }

    own.sort();
    other.sort();

    (own, other)
}

fn watch_sources(directory: &Path, generated: &Path) {
    let Ok(entries) = fs::read_dir(directory) else {
        return;
    };

    for entry in entries.flatten() {
        let path = entry.path();

        if path.is_dir() {
            watch_sources(&path, generated);
        } else if path != generated {
            println!("cargo:rerun-if-changed={}", path.display());
        }
    }
}

fn main() {
    let target_os = env::var("CARGO_CFG_TARGET_OS").unwrap_or_default();
    let msvc = env::var("CARGO_CFG_TARGET_ENV").is_ok_and(|value| value == "msvc");

    let manifest = PathBuf::from(env::var("CARGO_MANIFEST_DIR").expect("manifest dir"));
    let source = manifest.join("vendor/sfizz");
    let out = PathBuf::from(env::var("OUT_DIR").expect("out dir"));
    let build = out.join("sfizz-build");
    let libdir = if msvc {
        build.join("library/lib/Release")
    } else {
        build.join("library/lib")
    };

    println!("cargo:rerun-if-changed=build.rs");
    println!("cargo:rerun-if-changed=native/sfizz_shim.cpp");
    println!("cargo:rerun-if-env-changed=CMAKE");
    watch_sources(&source, &source.join("src/sfizz/Config.h"));

    let cmake = env::var_os("CMAKE").unwrap_or_else(|| "cmake".into());
    let mut options: Vec<&str> = Vec::new();

    if msvc {
        options.extend(["-A", "x64", "-DCMAKE_MSVC_RUNTIME_LIBRARY=MultiThreadedDLL"]);
    }

    options.extend([
        "-DCMAKE_BUILD_TYPE=Release",
        "-DBUILD_SHARED_LIBS=OFF",
        "-DSFIZZ_SHARED=OFF",
        "-DENABLE_LTO=OFF",
        "-DCMAKE_POSITION_INDEPENDENT_CODE=ON",
        "-DSFIZZ_JACK=OFF",
        "-DSFIZZ_RENDER=OFF",
        "-DSFIZZ_TESTS=OFF",
        "-DSFIZZ_DEMOS=OFF",
        "-DSFIZZ_BENCHMARKS=OFF",
        "-DSFIZZ_USE_SNDFILE=OFF",
        "-DSFIZZ_GIT_SUBMODULE_CHECK=OFF",
    ]);

    let stamp = build.join("nodaw-configure.args");
    let wanted = format!("{}\n{}", cmake.to_string_lossy(), options.join("\n"));
    let configured = build.join("CMakeCache.txt").exists()
        && fs::read_to_string(&stamp).is_ok_and(|stamped| stamped == wanted);

    if !configured {
        let _ = fs::remove_file(build.join("CMakeCache.txt"));
        let _ = fs::remove_dir_all(build.join("CMakeFiles"));

        run(Command::new(&cmake)
            .args(&options)
            .arg("-S")
            .arg(&source)
            .arg("-B")
            .arg(&build));
        fs::write(&stamp, &wanted).expect("configure stamp");
    }

    let build_jobs = env::var("NUM_JOBS").unwrap_or_else(|_| "1".to_owned());

    run(Command::new(&cmake)
        .arg("--build")
        .arg(&build)
        .arg("--config")
        .arg("Release")
        .arg("--target")
        .arg("sfizz_static")
        .arg("--parallel")
        .arg(build_jobs));

    cc::Build::new()
        .cpp(true)
        .std("c++17")
        .file(manifest.join("native/sfizz_shim.cpp"))
        .include(source.join("src"))
        .warnings(false)
        .compile("sfizz_shim");

    let (own, other) = archives(&libdir, msvc);

    println!("cargo:rustc-link-search=native={}", libdir.display());
    println!("cargo:rustc-link-lib=static={}", main_archive(msvc));

    // Static archives resolve left to right and Abseil's reference each other, so list twice; MSVC refuses repeats.
    let passes = if msvc { 1 } else { 2 };

    for _ in 0..passes {
        for name in own.iter().chain(other.iter()) {
            println!("cargo:rustc-link-lib={name}");
        }
    }

    match target_os.as_str() {
        _ if msvc => println!("cargo:rustc-link-lib=dylib=shell32"),
        "macos" | "ios" | "freebsd" => println!("cargo:rustc-link-lib=dylib=c++"),
        _ => {
            println!("cargo:rustc-link-lib=dylib=stdc++");
            println!("cargo:rustc-link-lib=dylib=atomic");
        }
    }
}
