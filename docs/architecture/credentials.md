# Credentials and provider auth

- At-rest provider secrets live only in the native secure store (Stronghold) and are reached through the Pi `CredentialStore` adapter (`read`/metadata-only `list`/serialized `modify`/`delete`). They are never written to localStorage, project files, SQLite or chat history.

## Serialized writes

- `CredentialStore.modify` is serialized per provider in the renderer and commits through a native compare-and-set revision command, so OAuth refresh runs under the store lock and concurrent writers cannot lose an update.

## Secrets in the renderer

- Inference runs directly from the webview, so a credential/token used for a request necessarily exists transiently in renderer memory.
- Secure storage protects credentials **at rest**, not a compromised renderer at inference time; secrets are never persisted or logged transiently.
- A future threat model that forbids renderer secrets must use a narrow native/proxy transport — without moving the agent loop out of TypeScript.

## API keys and OAuth

- API-key login/refresh uses browser `@earendil-works/pi-ai` `Models`.
- Built-in subscription OAuth flows are Node-only upstream and are isolated behind the auth-only `PiAuthHelperPort` seam; when no helper is configured the UI shows a precise `oauth-requires-auth-helper` state.
- The helper (when it lands) may only start/answer/cancel/refresh a login — never run an agent, own chats, register tools, touch projects/filesystem/shell or host MCP.

## Provider registry

- Provider/model state has one source: the Pi-backed `PiProviderRegistry`.
- Custom OpenAI-compatible endpoints get destination validation and never send a fabricated `Authorization` header when they are keyless.
