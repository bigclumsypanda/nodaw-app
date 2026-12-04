use serde::Serialize;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SchemaIssue {
    pub location: String,
    pub message: String,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum OpenError {
    InvalidArchive { message: String },
    SchemaError { issues: Vec<SchemaIssue> },
    MissingResource { name: String },
}

impl OpenError {
    pub fn invalid_archive(message: impl Into<String>) -> Self {
        OpenError::InvalidArchive {
            message: message.into(),
        }
    }

    pub fn schema_issue(location: impl Into<String>, message: impl Into<String>) -> Self {
        OpenError::SchemaError {
            issues: vec![SchemaIssue {
                location: location.into(),
                message: message.into(),
            }],
        }
    }

    pub fn missing_resource(name: impl Into<String>) -> Self {
        OpenError::MissingResource { name: name.into() }
    }
}

impl std::fmt::Display for OpenError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            OpenError::InvalidArchive { message } => write!(f, "invalid archive: {message}"),
            OpenError::SchemaError { issues } => {
                write!(f, "schema error ({} issue(s)):", issues.len())?;
                for issue in issues {
                    write!(f, "\n  {}: {}", issue.location, issue.message)?;
                }
                Ok(())
            }
            OpenError::MissingResource { name } => write!(f, "missing resource: {name}"),
        }
    }
}

impl std::error::Error for OpenError {}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn schema_error_lists_all_issues_deterministically() {
        let error = OpenError::SchemaError {
            issues: vec![
                SchemaIssue {
                    location: "project.id".into(),
                    message: "invalid id".into(),
                },
                SchemaIssue {
                    location: "format.version".into(),
                    message: "unsupported version".into(),
                },
            ],
        };
        let rendered = error.to_string();
        assert!(rendered.contains("schema error (2 issue(s))"));
        assert!(rendered.contains("project.id: invalid id"));
        assert!(rendered.contains("format.version: unsupported version"));
    }

    #[test]
    fn open_error_serializes_with_kind_tag() {
        let value = serde_json::to_value(OpenError::invalid_archive("boom")).unwrap();
        assert_eq!(value["kind"], "invalid_archive");
        assert_eq!(value["message"], "boom");
    }
}
