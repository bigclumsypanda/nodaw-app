use std::io::Read;
use std::path::{Path, PathBuf};

use nodaw_plugin_ipc::control::PresetInfo;

use super::instance::ProgramList;

const FILE_LIMIT: usize = 2_000;
const PROGRAM_LIMIT: usize = 2_000;

pub fn preset_roots() -> Vec<PathBuf> {
    let home = std::env::var_os("HOME").map(PathBuf::from);
    let mut roots = Vec::new();

    if cfg!(target_os = "windows") {
        if let Some(profile) = std::env::var_os("USERPROFILE").map(PathBuf::from) {
            roots.push(profile.join("Documents").join("VST3 Presets"));
        }

        for variable in ["APPDATA", "PROGRAMDATA"] {
            if let Some(folder) = std::env::var_os(variable).map(PathBuf::from) {
                roots.push(folder.join("VST3 Presets"));
            }
        }
    } else if cfg!(target_os = "macos") {
        if let Some(home) = &home {
            roots.push(home.join("Library/Audio/Presets"));
        }

        roots.push(PathBuf::from("/Library/Audio/Presets"));
    } else {
        if let Some(home) = &home {
            roots.push(home.join(".vst3/presets"));
        }

        roots.push(PathBuf::from("/usr/share/vst3/presets"));
        roots.push(PathBuf::from("/usr/local/share/vst3/presets"));
    }

    roots
}

pub fn presets(
    plugin_id: &str,
    class_id: &str,
    vendor: &str,
    name: &str,
    lists: &[ProgramList],
    roots: &[PathBuf],
) -> Vec<PresetInfo> {
    let mut found = Vec::new();

    for root in roots {
        let folder = root.join(sanitize(vendor)).join(sanitize(name));

        collect(&folder, &folder, class_id, plugin_id, &mut found);
    }

    for list in lists.iter().filter(|list| !placeholders(&list.programs)) {
        for (index, program) in list.programs.iter().enumerate().take(PROGRAM_LIMIT) {
            if program.is_empty() || list.param.is_none() {
                continue;
            }

            found.push(PresetInfo {
                name: program.clone(),
                file: None,
                key: Some(format!("program:{}:{index}", list.id)),
                plugin_ids: vec![plugin_id.to_string()],
                features: Vec::new(),
                creators: Vec::new(),
                description: None,
                file_stamp: None,
            });
        }
    }

    found
}

fn placeholders(programs: &[String]) -> bool {
    programs.iter().all(|program| {
        let name = program.trim().to_ascii_lowercase();
        let number = ["program", "prog", "patch", "preset", "default", "init"]
            .iter()
            .find_map(|word| name.strip_prefix(word))
            .unwrap_or(&name)
            .trim_start_matches([' ', '-', '_', '#']);

        number.is_empty() || number.chars().all(|char| char.is_ascii_digit())
    })
}

fn sanitize(name: &str) -> String {
    name.chars()
        .map(|char| {
            if "\\/:*?\"<>|".contains(char) {
                '_'
            } else {
                char
            }
        })
        .collect()
}

fn collect(
    root: &Path,
    folder: &Path,
    class_id: &str,
    plugin_id: &str,
    found: &mut Vec<PresetInfo>,
) {
    let Ok(entries) = std::fs::read_dir(folder) else {
        return;
    };
    let mut entries: Vec<PathBuf> = entries.flatten().map(|entry| entry.path()).collect();

    entries.sort();

    for path in entries {
        if found.len() >= FILE_LIMIT {
            return;
        }

        if path.is_dir()
            && path
                .strip_prefix(root)
                .map_or(0, |relative| relative.components().count())
                < 4
        {
            collect(root, &path, class_id, plugin_id, found);
            continue;
        }

        let is_preset = path
            .extension()
            .is_some_and(|extension| extension.eq_ignore_ascii_case("vstpreset"));

        if !is_preset || !belongs_to(&path, class_id) {
            continue;
        }

        let features = path
            .parent()
            .and_then(|parent| parent.strip_prefix(root).ok())
            .map(|relative| {
                relative
                    .components()
                    .map(|part| part.as_os_str().to_string_lossy().to_lowercase())
                    .collect()
            })
            .unwrap_or_default();

        found.push(PresetInfo {
            name: path
                .file_stem()
                .map(|stem| stem.to_string_lossy().to_string())
                .unwrap_or_default(),
            file: Some(path.to_string_lossy().to_string()),
            key: None,
            plugin_ids: vec![plugin_id.to_string()],
            features,
            creators: Vec::new(),
            description: None,
            file_stamp: None,
        });
    }
}

fn belongs_to(path: &Path, class_id: &str) -> bool {
    let mut header = [0u8; 40];

    std::fs::File::open(path)
        .and_then(|mut file| file.read_exact(&mut header))
        .is_ok()
        && &header[..4] == b"VST3"
        && header[8..40].eq_ignore_ascii_case(class_id.as_bytes())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::vst3::state::{Chunks, VstPreset};

    #[test]
    fn preset_files_of_the_plugin_are_found_with_their_categories_and_programs_follow() {
        let root = std::env::temp_dir().join(format!("nodaw-vst3-presets-{}", std::process::id()));
        let folder = root.join("Vendor").join("Synth").join("Bass");
        let class = "6E33225254224A00AA69301AF318797D";

        std::fs::create_dir_all(&folder).expect("folders");

        for (file, class_id) in [
            ("Deep.vstpreset", class),
            ("Other.vstpreset", "00000000000000000000000000000000"),
        ] {
            let preset = VstPreset {
                class_id: class_id.into(),
                chunks: Chunks::default(),
            };

            std::fs::write(folder.join(file), preset.write()).expect("preset");
        }

        let lists = [ProgramList {
            id: 3,
            programs: vec!["Init".into(), "Pad".into()],
            param: Some(9),
        }];
        let found = presets(
            "vst3.x",
            class,
            "Vendor",
            "Synth",
            &lists,
            std::slice::from_ref(&root),
        );
        let names: Vec<&str> = found.iter().map(|preset| preset.name.as_str()).collect();

        assert_eq!(names, ["Deep", "Init", "Pad"]);
        assert_eq!(found[0].features, ["bass"]);
        assert_eq!(found[2].key.as_deref(), Some("program:3:1"));

        let numbered = [ProgramList {
            id: 4,
            programs: (1..=2048).map(|n| format!("Program {n}")).collect(),
            param: Some(9),
        }];

        assert!(presets("vst3.x", class, "Nobody", "Synth", &numbered, &[]).is_empty());

        let _ = std::fs::remove_dir_all(root);
    }

    #[test]
    fn numbered_slots_are_no_presets_but_a_named_list_is() {
        let slots: Vec<String> = (1..=2048).map(|index| format!("Program {index}")).collect();

        assert!(placeholders(&slots));
        assert!(placeholders(&[
            "Init".into(),
            "Default".into(),
            "Patch 2".into()
        ]));
        assert!(!placeholders(&["Program 1".into(), "Warm Pad".into()]));
    }
}
