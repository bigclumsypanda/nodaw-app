use std::collections::BTreeMap;
use std::fs;
use std::path::Path;

use super::import::Prepared;
use super::metadata;
use super::naming::clip;
use super::sources::LibrarySource;
use crate::content::manifest::{
    ArticulationEntry, PackFormat, PackInstrument, PackLibrary, PackLicense, PackManifest,
    PACK_FORMAT_ID, PACK_FORMAT_VERSION, USER_LICENSE, USER_ORIGIN,
};

pub(super) fn write_pack(
    staging: &Path,
    id: &str,
    opened: &LibrarySource,
    (library_path, source): (&str, &str),
    instruments: &[Prepared],
) -> Result<PackManifest, String> {
    let mut entries = Vec::new();

    for prepared in instruments {
        let converted = &prepared.converted;
        let mut words = vec![converted.name.clone(), opened.name.clone()];

        words.extend(prepared.folder_words.iter().cloned());
        words.extend(converted.words.iter().cloned());

        let role = metadata::role(&words);
        let mut entry = PackInstrument {
            id: format!("{id}/{}", prepared.slug),
            name: clip(&converted.name, 96),
            path: String::new(),
            bank: None,
            program: None,
            tier: None,
            drum_map: None,
            articulations: None,
            default_articulation: None,
            dynamics_cc: None,
            vibrato_cc: None,
            default_chain: None,
            chain_gain_db: None,
            playable_range: None,
            tuning: None,
            portable: false,
            fill_kit: None,
            sample: None,
            category: None,
            roles: vec![role.to_owned()],
            tags: metadata::tags(&words),
            description: clip(
                &format!("{}, from your library {}.", converted.name, opened.name),
                240,
            ),
            gain_db: 0.0,
        };

        if let Some((path, bank, program)) = &prepared.soundfont {
            entry.path = path.clone();
            entry.bank = Some(*bank);
            entry.program = Some(*program);

            if *bank == 128 {
                entry.roles = vec!["drums".into()];
                entry.drum_map = metadata::drum_map(&[metadata::Region {
                    low: 35,
                    high: 81,
                    sample: String::new(),
                }]);
            }
        } else {
            let path = format!("sfz/{}.sfz", prepared.slug);
            let regions: Vec<metadata::Region> = std::iter::once(&converted.sfz)
                .chain(converted.layers.iter().map(|layer| &layer.sfz))
                .flat_map(|sfz| metadata::regions(sfz))
                .collect();

            fs::write(staging.join(&path), &converted.sfz).map_err(|error| error.to_string())?;
            entry.path = path;

            if role == "drums" {
                entry.drum_map = metadata::drum_map(&regions);
            } else {
                entry.playable_range = metadata::playable_range(&regions);
            }

            entry.articulations = layers(staging, prepared)?;
            entry.default_articulation = converted
                .default_articulation
                .clone()
                .filter(|_| entry.articulations.is_some());

            if let Some(map) = entry.articulations.as_mut() {
                if entry.default_articulation.is_none() {
                    entry.default_articulation = Some(plain_default(staging, prepared, map)?);
                }
            }
        }

        entries.push(entry);
    }

    entries.sort_by(|left, right| left.id.cmp(&right.id));

    Ok(PackManifest {
        format: PackFormat {
            id: PACK_FORMAT_ID.into(),
            version: PACK_FORMAT_VERSION,
        },
        id: id.to_owned(),
        name: clip(&opened.name, 96),
        version: "1".into(),
        revision: None,
        license: PackLicense {
            id: USER_LICENSE.into(),
            author: "You".into(),
            source: String::new(),
        },
        files: Vec::new(),
        instruments: entries,
        models: Vec::new(),
        gear: Vec::new(),
        origin: Some(USER_ORIGIN.into()),
        library: Some(PackLibrary {
            path: library_path.to_owned(),
            format: opened.format.into(),
            source: Some(source.to_owned()),
        }),
    })
}

fn layers(
    staging: &Path,
    prepared: &Prepared,
) -> Result<Option<BTreeMap<String, ArticulationEntry>>, String> {
    if prepared.converted.layers.len() < 2 {
        return Ok(None);
    }

    let mut map = BTreeMap::new();

    for layer in &prepared.converted.layers {
        let path = format!("sfz/{}--{}.sfz", prepared.slug, layer.name);

        fs::write(staging.join(&path), &layer.sfz).map_err(|error| error.to_string())?;
        map.insert(
            layer.name.clone(),
            ArticulationEntry {
                keyswitch: None,
                cc: None,
                path: Some(path),
                gain_db: Some(0.0),
            },
        );
    }

    Ok(Some(map))
}

fn plain_default(
    staging: &Path,
    prepared: &Prepared,
    map: &mut BTreeMap<String, ArticulationEntry>,
) -> Result<String, String> {
    if map.contains_key("sustain") || map.len() >= 16 {
        return Ok(map.keys().next().cloned().unwrap_or_default());
    }

    let path = format!("sfz/{}--sustain.sfz", prepared.slug);

    fs::write(staging.join(&path), &prepared.converted.sfz).map_err(|error| error.to_string())?;
    map.insert(
        "sustain".into(),
        ArticulationEntry {
            keyswitch: None,
            cc: None,
            path: Some(path),
            gain_db: Some(0.0),
        },
    );

    Ok("sustain".into())
}
