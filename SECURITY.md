# Security policy

NoDAW opens project files, sample libraries, plugins and AI models from anywhere, runs an AI assistant that edits songs and can act on files, and can expose its tools to other programs over a local MCP server. Security reports get priority.

## Reporting a vulnerability

**Please do not open a public issue.** Report it privately on the repository's **Security** tab → **Report a vulnerability** ([private vulnerability reporting](https://docs.github.com/en/code-security/security-advisories/guidance-on-reporting-and-writing-information-about-vulnerabilities/privately-reporting-a-security-vulnerability)).

Include what you can of:

- the NoDAW version and the system (Windows, macOS or Linux version),
- what an attacker can do and what they need for it (a crafted `.nodaw` file, a sample library, an SFZ or SoundFont, an amp capture, a content pack, a web page, an MCP server, a chat message…),
- steps or a proof of concept.

Once a fix is released the advisory is published, crediting you if you wish.

## Supported versions

NoDAW is in beta. Only the latest release gets security fixes; installed copies update themselves.

## In scope

- A crafted `.nodaw` file, sample library, SFZ, SoundFont, amp capture, impulse response or content pack escaping its bounds: path traversal, oversized entries, reading or writing outside the paths the user chose, crashing the app.
- Script running in the app from project content, model output or Markdown, or a Content Security Policy bypass.
- Provider keys or MCP tokens leaving the vault: in logs, project files, the database, chat history or requests to another host.
- Content the assistant reads (a file, a web page, a tool result) making it act beyond what the user asked.
- The local MCP server accepting requests it should refuse (DNS rebinding, another origin).
- The webview naming a file the native side reads or writes without the user's pick or the assistant's request.
- The updater accepting a package not signed with the release key.

## Out of scope

- The assistant doing what the user asked with the tools and file access the user left turned on.
- What a plugin the user installed does: plugins run as native code with the user's rights in a separate helper process; NoDAW keeps a crashing plugin from taking the app down but does not sandbox plugins.
- What the user's own AI provider or a third-party MCP server does with data sent to it.
- An MCP server the user exposed to their local network on purpose (it has no authentication by design).
- Missing OS code signing of the installers.
- Issues that need a computer already controlled by an attacker.

## How NoDAW is built to be safe

- Project files, sample libraries, plugin scans and model files are untrusted: the native side bounds and validates them, and the sampler is fuzzed against malformed SFZ and sample headers.
- Plugins load only in a helper process with a cleared environment, one process per plugin instance.
- Provider secrets live only in a Stronghold vault whose password is in the system keyring.
- File access goes through a native path guard; the webview never names arbitrary paths.
- Update packages are signed and checked against a public key built into the app.
