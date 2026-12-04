const MAGIC: &[u8; 4] = b"NDV3";
const VERSION: u32 = 1;

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Chunks {
    pub component: Vec<u8>,
    pub controller: Vec<u8>,
}

impl Chunks {
    pub fn encode(&self) -> Vec<u8> {
        let mut bytes = Vec::with_capacity(16 + self.component.len() + self.controller.len());

        bytes.extend_from_slice(MAGIC);
        bytes.extend_from_slice(&VERSION.to_le_bytes());

        for chunk in [&self.component, &self.controller] {
            bytes.extend_from_slice(&(chunk.len() as u32).to_le_bytes());
            bytes.extend_from_slice(chunk);
        }

        bytes
    }

    pub fn decode(bytes: &[u8]) -> Result<Self, String> {
        let invalid = || "the state is not a VST3 state of NoDAW".to_string();

        if bytes.len() < 8 || &bytes[..4] != MAGIC {
            return Err(invalid());
        }

        if u32::from_le_bytes(bytes[4..8].try_into().map_err(|_| invalid())?) != VERSION {
            return Err("the VST3 state was written by another NoDAW version".into());
        }

        let mut rest = &bytes[8..];
        let mut chunk = || -> Result<Vec<u8>, String> {
            let length = rest
                .get(..4)
                .and_then(|length| length.try_into().ok())
                .map(u32::from_le_bytes)
                .ok_or_else(invalid)? as usize;
            let data = rest.get(4..4 + length).ok_or_else(invalid)?.to_vec();

            rest = &rest[4 + length..];

            Ok(data)
        };
        let component = chunk()?;
        let controller = chunk()?;

        Ok(Self {
            component,
            controller,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn state_blobs_round_trip() {
        let chunks = Chunks {
            component: vec![1, 2, 3],
            controller: b"controller".to_vec(),
        };

        assert_eq!(Chunks::decode(&chunks.encode()), Ok(chunks.clone()));
        assert!(Chunks::decode(b"NDV3").is_err());
        assert!(Chunks::decode(&chunks.encode()[..10]).is_err());
    }
}
