use std::io;
use std::path::Path;

use serde::Serialize;

use crate::format::error::{OpenError, SchemaIssue};

pub type CommitFn<'a> = dyn Fn(&Path, &[u8]) -> io::Result<()> + 'a;

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum DocumentStoreError {
    InvalidArchive {
        message: String,
    },
    SchemaError {
        issues: Vec<SchemaIssue>,
    },
    MissingResource {
        name: String,
    },
    OpenIo {
        message: String,
    },
    SerializeFailed {
        message: String,
    },
    SelfValidation {
        message: String,
    },
    SaveIo {
        #[serde(rename = "ioKind")]
        io_kind: String,
        message: String,
    },
    Service {
        message: String,
    },
    Security(crate::security::error::SecurityError),
    ExternalConflict {
        #[serde(rename = "modifiedAt")]
        modified_at: String,
        #[serde(rename = "sizeBytes")]
        size_bytes: u64,
        sha256: String,
    },
    TargetMissing {
        message: String,
    },
}

impl DocumentStoreError {
    pub fn schema_issue(location: impl Into<String>, message: impl Into<String>) -> Self {
        DocumentStoreError::SchemaError {
            issues: vec![SchemaIssue {
                location: location.into(),
                message: message.into(),
            }],
        }
    }

    pub fn service(message: impl Into<String>) -> Self {
        DocumentStoreError::Service {
            message: message.into(),
        }
    }

    pub fn save_io(error: &io::Error) -> Self {
        DocumentStoreError::SaveIo {
            io_kind: io_kind_tag(error.kind()).to_string(),
            message: format!("cannot commit the document to disk: {error}"),
        }
    }
}

impl From<OpenError> for DocumentStoreError {
    fn from(error: OpenError) -> Self {
        match error {
            OpenError::InvalidArchive { message } => DocumentStoreError::InvalidArchive { message },
            OpenError::SchemaError { issues } => DocumentStoreError::SchemaError { issues },
            OpenError::MissingResource { name } => DocumentStoreError::MissingResource { name },
        }
    }
}

impl From<crate::security::error::CommandError> for DocumentStoreError {
    fn from(error: crate::security::error::CommandError) -> Self {
        match error {
            crate::security::error::CommandError::Security(security) => {
                DocumentStoreError::Security(security)
            }
            crate::security::error::CommandError::Service(service) => DocumentStoreError::Service {
                message: service.message,
            },
            crate::security::error::CommandError::Render(render) => DocumentStoreError::Service {
                message: format!(
                    "native render failed ({:?}): {}",
                    render.code, render.message
                ),
            },
        }
    }
}

impl std::fmt::Display for DocumentStoreError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            DocumentStoreError::InvalidArchive { message } => {
                write!(f, "invalid archive: {message}")
            }
            DocumentStoreError::SchemaError { issues } => {
                write!(f, "schema error ({} issue(s))", issues.len())
            }
            DocumentStoreError::MissingResource { name } => write!(f, "missing resource: {name}"),
            DocumentStoreError::OpenIo { message } => write!(f, "open failed: {message}"),
            DocumentStoreError::SerializeFailed { message } => {
                write!(f, "serialization failed: {message}")
            }
            DocumentStoreError::SelfValidation { message } => {
                write!(f, "generated container failed validation: {message}")
            }
            DocumentStoreError::SaveIo { io_kind, message } => {
                write!(f, "save failed ({io_kind}): {message}")
            }
            DocumentStoreError::Service { message } => f.write_str(message),
            DocumentStoreError::Security(security) => {
                write!(f, "[{}] {}", security.code, security.message)
            }
            DocumentStoreError::ExternalConflict { .. } => {
                write!(f, "the file changed outside NoDAW since it was last loaded")
            }
            DocumentStoreError::TargetMissing { message } => write!(f, "{message}"),
        }
    }
}

impl std::error::Error for DocumentStoreError {}

fn io_kind_tag(kind: io::ErrorKind) -> &'static str {
    match kind {
        io::ErrorKind::NotFound => "not_found",
        io::ErrorKind::PermissionDenied => "permission_denied",
        io::ErrorKind::StorageFull => "storage_full",
        io::ErrorKind::AlreadyExists => "already_exists",
        io::ErrorKind::InvalidInput => "invalid_input",
        _ => "other",
    }
}
