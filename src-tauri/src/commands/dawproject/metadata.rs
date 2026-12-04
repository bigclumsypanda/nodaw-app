use super::ExportDawprojectRequest;
use crate::commands::handoff::escape_xml;

pub(super) fn metadata_xml(request: &ExportDawprojectRequest) -> String {
    let tags = &request.tags;
    let present = |value: &Option<String>| {
        value
            .as_deref()
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .map(str::to_owned)
    };
    let title = present(&tags.title)
        .or_else(|| present(&request.title))
        .unwrap_or_else(|| "NoDAW project".to_owned());
    let year = present(&tags.date).map(|date| date.chars().take(4).collect::<String>());
    let comment = present(&tags.comment).unwrap_or_else(|| "Exported by NoDAW".to_owned());
    let fields = [
        ("Title", Some(title)),
        ("Artist", present(&tags.artist)),
        ("Album", present(&tags.album)),
        ("Composer", present(&tags.composer)),
        ("Songwriter", present(&tags.lyricist)),
        ("Producer", present(&tags.producer)),
        ("Year", year),
        ("Genre", present(&tags.genre)),
        ("Copyright", present(&tags.copyright)),
        ("Website", present(&tags.website)),
        ("Comment", Some(comment)),
    ];
    let mut metadata =
        String::from("<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\n<MetaData>\n");

    for (element, value) in fields {
        if let Some(value) = value {
            metadata.push_str(&format!(
                "  <{element}>{}</{element}>\n",
                escape_xml(&value)
            ));
        }
    }

    metadata.push_str("</MetaData>\n");
    metadata
}
