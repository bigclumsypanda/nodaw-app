pub use nodaw_plugin_ipc::vst3_state::Chunks;

pub struct VstPreset {
    pub class_id: String,
    pub chunks: Chunks,
}

pub const PRESET_LIMIT: u64 = 32 << 20;

impl VstPreset {
    pub fn parse(bytes: &[u8]) -> Result<Self, String> {
        let invalid = || "the file is not a VST3 preset".to_string();
        let read_i64 = |at: usize| -> Result<i64, String> {
            Ok(i64::from_le_bytes(
                bytes
                    .get(at..at + 8)
                    .ok_or_else(invalid)?
                    .try_into()
                    .map_err(|_| invalid())?,
            ))
        };

        if bytes.len() < 48 || &bytes[..4] != b"VST3" {
            return Err(invalid());
        }

        let class_id = String::from_utf8_lossy(&bytes[8..40]).to_string();
        let list = usize::try_from(read_i64(40)?).map_err(|_| invalid())?;

        if bytes.get(list..list + 4) != Some(b"List".as_slice()) {
            return Err(invalid());
        }

        let count = i32::from_le_bytes(
            bytes
                .get(list + 4..list + 8)
                .ok_or_else(invalid)?
                .try_into()
                .map_err(|_| invalid())?,
        );
        let mut chunks = Chunks::default();

        for entry in 0..count.clamp(0, 64) as usize {
            let at = list + 8 + entry * 20;
            let id = bytes.get(at..at + 4).ok_or_else(invalid)?;
            let offset = usize::try_from(read_i64(at + 4)?).map_err(|_| invalid())?;
            let size = usize::try_from(read_i64(at + 12)?).map_err(|_| invalid())?;
            let data = bytes
                .get(offset..offset.saturating_add(size))
                .ok_or_else(invalid)?
                .to_vec();

            match id {
                b"Comp" => chunks.component = data,
                b"Cont" => chunks.controller = data,
                _ => {}
            }
        }

        Ok(Self { class_id, chunks })
    }

    #[cfg(test)]
    pub fn write(&self) -> Vec<u8> {
        let mut bytes = Vec::new();
        let mut entries = Vec::new();

        bytes.extend_from_slice(b"VST3");
        bytes.extend_from_slice(&1i32.to_le_bytes());
        bytes.extend_from_slice(
            format!("{:0<32}", self.class_id)
                .as_bytes()
                .get(..32)
                .unwrap_or_default(),
        );
        bytes.extend_from_slice(&0i64.to_le_bytes());

        for (id, data) in [
            (b"Comp", &self.chunks.component),
            (b"Cont", &self.chunks.controller),
        ] {
            entries.push((id, bytes.len() as i64, data.len() as i64));
            bytes.extend_from_slice(data);
        }

        let list = bytes.len() as i64;

        bytes[40..48].copy_from_slice(&list.to_le_bytes());
        bytes.extend_from_slice(b"List");
        bytes.extend_from_slice(&(entries.len() as i32).to_le_bytes());

        for (id, offset, size) in entries {
            bytes.extend_from_slice(id);
            bytes.extend_from_slice(&offset.to_le_bytes());
            bytes.extend_from_slice(&size.to_le_bytes());
        }

        bytes
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn preset_files_round_trip() {
        let chunks = Chunks {
            component: vec![1, 2, 3],
            controller: b"controller".to_vec(),
        };

        let preset = VstPreset {
            class_id: "6E33225254224A00AA69301AF318797D".into(),
            chunks: chunks.clone(),
        };
        let parsed = VstPreset::parse(&preset.write()).expect("preset");

        assert_eq!(parsed.class_id, preset.class_id);
        assert_eq!(parsed.chunks, chunks);
        assert!(VstPreset::parse(b"VST3 but nothing else").is_err());
    }
}
