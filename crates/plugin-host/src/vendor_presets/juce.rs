use std::fmt::Write as _;

const XML_MAGIC: [u8; 4] = *b"VC2!";

const MAX_DEPTH: usize = 64;
const MAX_ITEMS: usize = 200_000;

const BASE64: &[u8; 64] = b".ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+";

pub fn xml_state(xml: &str) -> Vec<u8> {
    let body = strip_declaration(xml).trim();
    let mut state = Vec::with_capacity(body.len() + 9);

    state.extend_from_slice(&XML_MAGIC);
    state.extend_from_slice(&(body.len() as u32).to_le_bytes());
    state.extend_from_slice(body.as_bytes());
    state.push(0);
    state
}

pub fn value_tree_xml(stream: &[u8]) -> Result<String, String> {
    let mut reader = Reader {
        bytes: stream,
        at: 0,
        items: 0,
    };
    let mut xml = String::new();

    reader.tree(&mut xml, 0)?;

    Ok(xml)
}

fn strip_declaration(xml: &str) -> &str {
    let text = xml.trim_start_matches('\u{feff}').trim_start();

    if !text.starts_with("<?xml") {
        return text;
    }

    text.find("?>").map_or(text, |end| &text[end + 2..])
}

struct Reader<'a> {
    bytes: &'a [u8],
    at: usize,
    items: usize,
}

impl Reader<'_> {
    fn tree(&mut self, xml: &mut String, depth: usize) -> Result<(), String> {
        if depth > MAX_DEPTH {
            return Err("the preset nests too deeply".into());
        }

        let kind = self.string()?;

        if !is_xml_name(&kind) {
            return Err("the preset is not a value tree".into());
        }

        xml.push('<');
        xml.push_str(&kind);

        for _ in 0..self.count()? {
            let name = self.string()?;
            let value = self.value()?;

            if !is_xml_name(&name) {
                return Err("the preset has an unnamed property".into());
            }

            let _ = write!(xml, " {name}=\"");
            escape(xml, &value);
            xml.push('"');
        }

        let children = self.count()?;

        if children == 0 {
            xml.push_str("/>");
            return Ok(());
        }

        xml.push('>');

        for _ in 0..children {
            self.tree(xml, depth + 1)?;
        }

        let _ = write!(xml, "</{kind}>");

        Ok(())
    }

    fn count(&mut self) -> Result<usize, String> {
        let count = usize::try_from(self.compressed_int()?).map_err(|_| "a negative count")?;

        self.items += count;

        if self.items > MAX_ITEMS || count > self.bytes.len() {
            return Err("the preset is too large".into());
        }

        Ok(count)
    }

    fn value(&mut self) -> Result<String, String> {
        let size = usize::try_from(self.compressed_int()?).map_err(|_| "a negative size")?;

        if size == 0 {
            return Ok(String::new());
        }

        let marker = self.take(1)?[0];
        let body = self.take(size - 1)?;

        match marker {
            1 => Ok(i32::from_le_bytes(fixed(body)?).to_string()),
            2 => Ok("1".into()),
            3 => Ok("0".into()),
            4 => Ok(double(f64::from_le_bytes(fixed(body)?))),
            5 => Ok(String::from_utf8_lossy(body.strip_suffix(&[0]).unwrap_or(body)).into_owned()),
            6 => Ok(i64::from_le_bytes(fixed(body)?).to_string()),
            8 => Ok(format!("base64:{}", base64(body))),
            _ => Ok(String::new()),
        }
    }

    fn string(&mut self) -> Result<String, String> {
        let rest = &self.bytes[self.at..];
        let end = rest
            .iter()
            .position(|&byte| byte == 0)
            .ok_or("the preset ends inside a name")?;
        let text = String::from_utf8_lossy(&rest[..end]).into_owned();

        self.at += end + 1;

        Ok(text)
    }

    fn compressed_int(&mut self) -> Result<i32, String> {
        let head = self.take(1)?[0];
        let length = usize::from(head & 0x7f);

        if length > 4 {
            return Err("the preset has a malformed number".into());
        }

        let mut bytes = [0u8; 4];

        bytes[..length].copy_from_slice(self.take(length)?);

        let value = i32::from_le_bytes(bytes);

        Ok(if head & 0x80 == 0 {
            value
        } else {
            value.wrapping_neg()
        })
    }

    fn take(&mut self, count: usize) -> Result<&[u8], String> {
        let end = self
            .at
            .checked_add(count)
            .filter(|&end| end <= self.bytes.len())
            .ok_or("the preset ends early")?;
        let taken = &self.bytes[self.at..end];

        self.at = end;

        Ok(taken)
    }
}

fn fixed<const N: usize>(body: &[u8]) -> Result<[u8; N], String> {
    body.get(..N)
        .and_then(|bytes| bytes.try_into().ok())
        .ok_or_else(|| "the preset has a malformed value".to_string())
}

fn double(value: f64) -> String {
    if value.is_finite() {
        format!("{value:?}")
    } else {
        "0.0".into()
    }
}

fn base64(bytes: &[u8]) -> String {
    let groups = (bytes.len() * 8).div_ceil(6);
    let mut text = format!("{}.", bytes.len());

    for group in 0..groups {
        let mut value = 0usize;

        for bit in 0..6 {
            let at = group * 6 + bit;

            if at / 8 < bytes.len() && bytes[at / 8] >> (at % 8) & 1 == 1 {
                value |= 1 << bit;
            }
        }

        text.push(char::from(BASE64[value]));
    }

    text
}

fn is_xml_name(name: &str) -> bool {
    let mut chars = name.chars();
    let starts_well = chars
        .next()
        .is_some_and(|first| first.is_alphabetic() || first == '_' || first == ':');

    starts_well && chars.all(|c| c.is_alphanumeric() || matches!(c, '_' | ':' | '-' | '.'))
}

fn escape(xml: &mut String, value: &str) {
    for c in value.chars() {
        match c {
            '&' => xml.push_str("&amp;"),
            '<' => xml.push_str("&lt;"),
            '>' => xml.push_str("&gt;"),
            '"' => xml.push_str("&quot;"),
            c if u32::from(c) < 0x20 => {
                let _ = write!(xml, "&#{};", u32::from(c));
            }
            c => xml.push(c),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn compressed(value: i32) -> Vec<u8> {
        if value == 0 {
            return vec![0];
        }

        let bytes = value.unsigned_abs().to_le_bytes();
        let length = bytes.iter().rposition(|&byte| byte != 0).unwrap_or(0) + 1;
        let mut out = vec![length as u8 | if value < 0 { 0x80 } else { 0 }];

        out.extend_from_slice(&bytes[..length]);
        out
    }

    fn name(text: &str) -> Vec<u8> {
        let mut out = text.as_bytes().to_vec();

        out.push(0);
        out
    }

    fn value(marker: u8, body: &[u8]) -> Vec<u8> {
        let mut out = compressed(body.len() as i32 + 1);

        out.push(marker);
        out.extend_from_slice(body);
        out
    }

    #[test]
    fn a_value_tree_becomes_the_xml_juce_writes_for_it() {
        let mut stream = name("Odin");

        stream.extend(compressed(1));
        stream.extend(name("label"));
        stream.extend(value(5, b"a<b\0"));
        stream.extend(compressed(2));

        stream.extend(name("PARAM"));
        stream.extend(compressed(3));
        stream.extend(name("id"));
        stream.extend(value(5, b"amp_gain\0"));
        stream.extend(name("value"));
        stream.extend(value(4, &0.25f64.to_le_bytes()));
        stream.extend(name("on"));
        stream.extend(value(2, &[]));
        stream.extend(compressed(0));

        stream.extend(name("misc"));
        stream.extend(compressed(2));
        stream.extend(name("version"));
        stream.extend(value(1, &(-7i32).to_le_bytes()));
        stream.extend(name("blob"));
        stream.extend(value(8, &[0xff, 0x01]));
        stream.extend(compressed(0));

        let xml = value_tree_xml(&stream).unwrap();

        assert_eq!(
            xml,
            "<Odin label=\"a&lt;b\"><PARAM id=\"amp_gain\" value=\"0.25\" on=\"1\"/>\
             <misc version=\"-7\" blob=\"base64:2.+G.\"/></Odin>"
        );
    }

    #[test]
    fn juce_base64_takes_bits_from_the_bottom() {
        assert_eq!(base64(&[0xff, 0x01]), "2.+G.");
        assert_eq!(base64(&[]), "0.");
    }

    #[test]
    fn malformed_streams_are_refused_without_panicking() {
        let mut deep = Vec::new();

        for _ in 0..100 {
            deep.extend(name("a"));
            deep.extend(compressed(0));
            deep.extend(compressed(1));
        }

        let cases: [&[u8]; 5] = [
            b"",
            b"Odin",
            b"Odin\0\x05",
            b"Odin\0\x01\xff\xff\xff\x7f",
            &deep,
        ];

        for case in cases {
            assert!(value_tree_xml(case).is_err());
        }

        let mut lying = name("Odin");

        lying.extend(compressed(1));
        lying.extend(name("x"));
        lying.extend(compressed(1_000));

        assert!(value_tree_xml(&lying).is_err());
    }

    #[test]
    fn xml_goes_into_the_envelope_without_its_declaration() {
        let state = xml_state("<?xml version=\"1.0\"?>\n<tal a=\"1\"/>\n");

        assert_eq!(&state[..4], b"VC2!");
        assert_eq!(u32::from_le_bytes(state[4..8].try_into().unwrap()), 12);
        assert_eq!(&state[8..20], b"<tal a=\"1\"/>");
        assert_eq!(state.last(), Some(&0));
    }
}
