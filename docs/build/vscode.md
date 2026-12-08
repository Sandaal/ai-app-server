# VS Code

The AI App Server extension adds:

- **New app from a blueprint** (Command Palette → *AI App: New App from Blueprint…*).
- **The Prime Health showcase** from the same command: nine department agents on the [agent mesh](mesh.md), downloaded from GitHub (about 110 KB) into your workspace. Follow *Run it* in its README.
- **Run with Hot Reload, Run Tests, Deploy**, plus *Show Model Calls*, *Show Recent Traces*, *Open Console* and *Start Local Server*.
- An **AI Apps** view in the Explorer, with each app's versions and one-click rollback.
- **Completion and checks for `ai-app.yaml`** (needs the [YAML extension](https://marketplace.visualstudio.com/items?itemName=redhat.vscode-yaml)).

## Install

In VS Code, open the Extensions view, search for **AI App Server** and click *Install*, or run:

```bash
code --install-extension sandaal.aiapp-vscode
```

It's on the [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=sandaal.aiapp-vscode) and on [Open VSX](https://open-vsx.org/extension/sandaal/aiapp-vscode) (for VSCodium, Cursor and other editors that use Open VSX).

For an offline machine, download `aiapp-vscode-VERSION.vsix` from the [Download](../download.md) page and run `code --install-extension aiapp-vscode-4.2.0.vsix`, or in VS Code: Extensions view → `…` menu → *Install from VSIX…*.

The extension talks to a server on the same machine (`aiapp serve`).

## Without the extension

Completion for `ai-app.yaml` works with just the YAML extension: add this line at the top of the file:

```yaml
# yaml-language-server: $schema=https://raw.githubusercontent.com/Sandaal/ai-app-server/main/schema/ai-app.schema.json
```

## Coding assistants

Each new app includes `.github/copilot-instructions.md`, so GitHub Copilot (and other assistants that read it) know the SDK and write correct handlers, tools and manifests.
