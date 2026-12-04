use std::time::Duration;

use serde::Deserialize;

pub(super) const DEFAULT_MAX: Duration = Duration::from_secs(60);
pub(super) const QUIET: Duration = Duration::from_millis(500);
const HEAVY_QUIET: Duration = Duration::from_secs(3);

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Deserialize)]
#[serde(untagged)]
pub enum SettleSetting {
    #[default]
    #[serde(skip)]
    Auto,
    Seconds(u32),
    Named(SettleName),
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum SettleName {
    Auto,
    Off,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Policy {
    pub max: Duration,
    pub quiet: Duration,
    pub heavy: bool,
    pub sampler: bool,
    pub chord: bool,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Weight {
    pub sampler: bool,
    pub bridged: bool,
    // sfizz gets no probe chord: it kept a looped probe voice through the offline render; it loads its SFZ on state restore.
    pub chordless: bool,
}

impl Weight {
    pub fn heavy(self) -> bool {
        self.sampler || self.bridged
    }
}

impl Policy {
    pub fn of(setting: SettleSetting, weight: Weight) -> Option<Self> {
        let heavy = weight.heavy();
        let max = match setting {
            SettleSetting::Named(SettleName::Off) => return None,
            SettleSetting::Seconds(seconds) => {
                Duration::from_secs(u64::from(seconds.clamp(1, 600)))
            }
            SettleSetting::Auto | SettleSetting::Named(SettleName::Auto) => DEFAULT_MAX,
        };

        Some(Self {
            max,
            quiet: if heavy { HEAVY_QUIET } else { QUIET },
            heavy,
            sampler: weight.sampler,
            chord: !weight.chordless,
        })
    }
}

pub fn weight(name: &str, vendor: &str, file: &std::path::Path) -> Weight {
    const KNOWN: [&str; 20] = [
        "kontakt",
        "spitfire",
        "orchestral tools",
        "sine player",
        "eastwest",
        "uvi",
        "halion",
        "vienna",
        "decent sampler",
        "decent samples",
        "sfizz",
        "sfztools",
        "ample sound",
        "toontrack",
        "spectrasonics",
        "steven slate",
        "xln audio",
        "garritan",
        "embertone",
        "bfd",
    ];
    let words: String = format!(" {name} {vendor} ")
        .to_lowercase()
        .chars()
        .map(|c| if c.is_alphanumeric() { c } else { ' ' })
        .collect::<String>()
        .split_whitespace()
        .fold(String::from(" "), |text, word| text + word + " ");

    Weight {
        sampler: KNOWN
            .iter()
            .any(|known| words.contains(&format!(" {known} "))),
        bridged: nodaw_plugin_ipc::timeouts::is_yabridge(file),
        // Checked on Windows only: on Linux sfizz settles on the chord.
        chordless: cfg!(windows) && words.contains(" sfizz "),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn settings_become_policies() {
        let path = std::path::Path::new("/nonexistent/Plain.clap");

        let sampler = Weight {
            sampler: true,
            ..Weight::default()
        };
        let bridged = Weight {
            bridged: true,
            ..Weight::default()
        };

        assert_eq!(
            Policy::of(SettleSetting::Named(SettleName::Off), sampler),
            None
        );
        assert_eq!(
            Policy::of(SettleSetting::Auto, Weight::default())
                .map(|policy| (policy.max, policy.quiet)),
            Some((DEFAULT_MAX, QUIET))
        );
        assert_eq!(
            Policy::of(SettleSetting::Seconds(120), sampler).map(|policy| (
                policy.max,
                policy.quiet,
                policy.sampler
            )),
            Some((Duration::from_secs(120), HEAVY_QUIET, true))
        );
        assert_eq!(
            Policy::of(SettleSetting::Auto, bridged).map(|policy| (
                policy.quiet,
                policy.heavy,
                policy.sampler
            )),
            Some((HEAVY_QUIET, true, false))
        );
        assert!(weight("Kontakt 8", "Native Instruments", path).sampler);
        assert!(!weight("Massive X", "Native Instruments", path).heavy());
        assert!(weight("sfizz", "SFZTools", path).sampler);
        assert_eq!(weight("sfizz", "SFZTools", path).chordless, cfg!(windows));
        assert!(!weight("Kontakt 8", "Native Instruments", path).chordless);
        assert_eq!(
            Policy::of(SettleSetting::Auto, weight("sfizz", "SFZTools", path))
                .map(|policy| policy.chord),
            Some(!cfg!(windows))
        );
        assert!(!weight("Surge XT", "Surge Synth Team", path).heavy());
        assert!(!weight("Pluvial", "Rain Audio", path).heavy());

        let parsed: std::collections::HashMap<String, SettleSetting> =
            serde_json::from_str(r#"{"a":"off","b":"auto","c":90}"#).expect("settings");

        assert_eq!(parsed["a"], SettleSetting::Named(SettleName::Off));
        assert_eq!(parsed["c"], SettleSetting::Seconds(90));
    }
}
