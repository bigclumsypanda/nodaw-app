const FILE_MAGIC: &[u8; 4] = b"CcnK";
const CHUNK_PROGRAM: &[u8; 4] = b"FPCh";
const PLUGIN_ID: std::ops::Range<usize> = 16..20;
const NAME: std::ops::Range<usize> = 28..56;
const CHUNK_SIZE: std::ops::Range<usize> = 56..60;
const CHUNK: usize = 60;

pub struct Program<'a> {
    pub plugin_id: [u8; 4],
    pub name: String,
    pub chunk: &'a [u8],
}

pub fn program(bytes: &[u8]) -> Result<Program<'_>, String> {
    if bytes.len() < CHUNK || &bytes[..4] != FILE_MAGIC || &bytes[8..12] != CHUNK_PROGRAM {
        return Err("it is not a VST2 chunk program".into());
    }

    let size = u32::from_be_bytes(bytes[CHUNK_SIZE].try_into().expect("four bytes")) as usize;
    let chunk = bytes
        .get(CHUNK..)
        .and_then(|rest| rest.get(..size))
        .ok_or("the program is cut short")?;
    let name = &bytes[NAME];
    let name = &name[..name
        .iter()
        .position(|&byte| byte == 0)
        .unwrap_or(name.len())];

    Ok(Program {
        plugin_id: bytes[PLUGIN_ID].try_into().expect("four bytes"),
        name: String::from_utf8_lossy(name).trim().to_string(),
        chunk,
    })
}
