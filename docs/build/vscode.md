# VS Code

Build, run and deploy AI apps without leaving VS Code. This page takes you from nothing installed to a chat that answers from your own documents.

## Choose your setup

Your apps run on AI App Server, which the extension controls. Pick one row; after the install, every step is the same.

| Setup | Works on | Choose it when |
|---|---|---|
| **Windows** | Windows 10 and 11, x64 and ARM | you want apps to run directly on your PC |
| **macOS** | macOS 12 or later, Intel and Apple silicon | you want apps to run directly on your Mac |
| **Linux** | x64 and ARM, any distribution VS Code supports | you want apps to run directly on your computer |
| **Docker** | Windows, macOS and Linux | you don't want to install Python or the server, or Windows blocks them |
| **WSL or SSH** | a Linux system you reach from VS Code | your code lives there |

**You also need:**

- [VS Code](https://code.visualstudio.com) 1.90 or later. Cursor, VSCodium and similar editors can install the extension from Open VSX.
- **An AI model:** an API key from a [provider](../install/models.md), or [Ollama](https://ollama.com), which is free and runs on your computer.

You don't need a GPU or a cloud account. VS Code in the browser (vscode.dev) isn't supported, because it can't run a server.

## 1. Install

=== "Windows"

    1. In PowerShell (no admin rights needed), install the server and uv, which sets up Python for your apps:

        ```powershell
        irm https://github.com/Sandaal/ai-app-server/releases/latest/download/install.ps1 -OutFile install.ps1
        powershell -ExecutionPolicy Bypass -File install.ps1
        powershell -ExecutionPolicy ByPass -c "irm https://astral.sh/uv/install.ps1 | iex"
        ```

    2. In VS Code, open the Extensions view, search for **AI App Server** and click *Install*.
    3. Close every VS Code window and open it again, so it finds the new commands.

=== "macOS"

    1. In Terminal, install the server and uv, which sets up Python for your apps:

        ```bash
        curl -fsSLO https://github.com/Sandaal/ai-app-server/releases/latest/download/install.sh
        sh install.sh
        curl -LsSf https://astral.sh/uv/install.sh | sh
        ```

    2. In VS Code, open the Extensions view, search for **AI App Server** and click *Install*.
    3. Quit VS Code (`Cmd+Q`) and open it again, so it finds the new commands.

=== "Linux"

    1. In a terminal, install the server and uv, which sets up Python for your apps:

        ```bash
        curl -fsSLO https://github.com/Sandaal/ai-app-server/releases/latest/download/install.sh
        sh install.sh
        curl -LsSf https://astral.sh/uv/install.sh | sh
        ```

    2. In VS Code, open the Extensions view, search for **AI App Server** and click *Install*.
    3. Quit VS Code and open it again. If `aiapp` still isn't found, log out and in.

=== "Docker"

    The container has the server and Python, and VS Code installs the extension in it.

    1. Install [Docker](https://docs.docker.com/get-started/get-docker/) and start it. In VS Code, install the [Dev Containers](https://marketplace.visualstudio.com/items?itemName=ms-vscode-remote.remote-containers) extension.
    2. Open a folder for your apps, and create the file `.devcontainer/devcontainer.json` in it:

        ```json
        {
          "name": "AI App Server",
          "image": "ghcr.io/sandaal/aiapp-server:4.3",
          "remoteUser": "aiapp",
          "mounts": ["source=aiapp-vscode-data,target=/data,type=volume"],
          "runArgs": ["--add-host=host.docker.internal:host-gateway"],
          "forwardPorts": [8080],
          "customizations": {
            "vscode": { "extensions": ["sandaal.aiapp-vscode", "redhat.vscode-yaml"] }
          }
        }
        ```

    3. Open the Command Palette and run **Dev Containers: Reopen in Container**. The first time, it downloads the image (about 210 MB).

    Your apps stay in your folder. The server's data is kept in the Docker volume `aiapp-vscode-data`. The image has no Git, so commit from a normal VS Code window.

    !!! note
        Start the server from VS Code, as in step 2 below. The extension can't control a server you started with `docker run`.

=== "WSL or SSH"

    1. Install the [WSL](https://marketplace.visualstudio.com/items?itemName=ms-vscode-remote.remote-wsl) or [Remote - SSH](https://marketplace.visualstudio.com/items?itemName=ms-vscode-remote.remote-ssh) extension, and connect to the Linux system.
    2. In that window's terminal, install the server and uv:

        ```bash
        curl -fsSLO https://github.com/Sandaal/ai-app-server/releases/latest/download/install.sh
        sh install.sh
        curl -LsSf https://astral.sh/uv/install.sh | sh
        ```

    3. In the Extensions view, install **AI App Server** for that system (*Install in WSL* or *Install in SSH*).
    4. Close the window and connect again.

    With Ollama, install it on the same Linux system.

**Prefer not to run a script?** Install by hand instead, in a few minutes: [Windows](../install/windows.md#install-without-a-script), [macOS](../install/macos.md#install-without-a-script), [Linux](../install/linux.md#install-without-a-script). Or use Docker, which installs nothing else on your computer.

**Check:** open a terminal in VS Code (*Terminal → New Terminal*) and run `aiapp version`. It prints the version number.

For completion and error checks in `ai-app.yaml`, also install the [YAML extension](https://marketplace.visualstudio.com/items?itemName=redhat.vscode-yaml). The Docker setup already includes it.

## 2. Open a folder and start the server

1. *File → Open Folder…*, and choose or create a folder for your apps. With Docker, it's already open.
2. Open the Command Palette (`Ctrl+Shift+P`, or `Cmd+Shift+P` on a Mac) and run **AI App: Start Local Server**.

Leave its terminal open: closing it stops the server. The first start can take a minute while Python is set up.

## 3. Connect a model

=== "Local and free (Ollama)"

    Install [Ollama](https://ollama.com) on your computer, then run these in a terminal there, not in the container if you use Docker (about 2.3 GB to download):

    ```bash
    ollama pull llama3.2
    ollama pull nomic-embed-text
    ```

=== "OpenAI"

    In a new terminal:

    ```bash
    aiapp secret set OPENAI_API_KEY      # paste the key when asked
    ```

=== "Others"

    Azure OpenAI, Anthropic, Gemini and Bedrock: see [Model providers](../install/models.md) for the key names.

The server stores keys encrypted. They are never written to your app's files.

## 4. Create the app

1. Run **AI App: New App from Blueprint…** from the Command Palette.
2. Choose **Knowledge chat**.
3. Accept the suggested name, `my-knowledge`.
4. Choose your provider: `ollama` for the local model.

The app appears as a folder, and its `ai-app.yaml` opens.

!!! note "Docker with Ollama"
    Inside the container, `localhost` is the container itself. In `ai-app.yaml`, change `localhost` to `host.docker.internal` in both model lines. On Linux, Ollama must also accept connections from containers (`OLLAMA_HOST=0.0.0.0`), which opens it to your network too; a hosted model is simpler there.

## 5. Connect your documents

Put your files in the app's `policies` folder. A sample is already there, so you can also continue without your own.

In `ai-app.yaml`, change `sources: []` to this, and save:

```yaml
sources: [{ path: ./policies/ }]
```

Until you do this, the chat runs but says it can't find anything in the documents.

## 6. Run it and ask

1. Press ▶ at the top right of `ai-app.yaml` (*Run with Hot Reload*).
2. Open the link shown in the terminal: `http://127.0.0.1:8080/apps/my-knowledge/`.
3. Ask: *How many days of annual leave do employees get?*

The answer, 25 days, comes with its source. Leave it running: when you save a change or add a document, the app updates by itself.

## What next

| To | Run |
|---|---|
| Check the app with scripted models, at no cost | **AI App: Run Tests** |
| Save a version you can return to | **AI App: Deploy** |
| Go back to an earlier version | Explorer → **AI Apps** view → right-click a version → *Roll Back to This Version* |
| See what the model was asked, and the cost | **AI App: Show Model Calls**, **AI App: Show Recent Traces** |
| See and manage the server and your apps in a web page | **AI App: Open Admin** ([Admin](../operate/console.md)) |
| Start from another app | **AI App: New App from Blueprint…**: the [ten blueprints](blueprints.md), or Prime Health, nine agents on the [agent mesh](mesh.md) (a download of about 110 KB; follow *Run it* in its README) |

New apps include `.github/copilot-instructions.md`, so GitHub Copilot and assistants that read it know the SDK.

## If something doesn't work

| You see | Do this |
|---|---|
| `aiapp` is not recognized, or `spawn aiapp ENOENT` | Close all VS Code windows and reopen. Still there? Set `aiapp.path` in Settings to the full path of the program; on Windows that is `%LOCALAPPDATA%\Programs\aiapp\aiapp.exe`, with the real folder in place of `%LOCALAPPDATA%` |
| `server not running` | Run **AI App: Start Local Server**, and keep its terminal open |
| `workers failed to start` | Python isn't ready. Install uv, restart VS Code and start the server again. The server's terminal shows the exact error |
| `An Application Control policy has blocked this file` | See [Windows: Smart App Control](#windows-smart-app-control) |
| *I couldn't find anything about that in the indexed documents* | Check [step 5](#5-connect-your-documents) |
| `denied` when Docker downloads the image | An old login is in the way: run `docker logout ghcr.io`, then try again |
| The app can't reach Ollama from Docker | See the note in [step 4](#4-create-the-app) |
| **Open a folder first** | *File → Open Folder…*, then run the command again |
| No completion in `ai-app.yaml` | Install the YAML extension |

More: [Troubleshooting](../operate/troubleshooting.md).

### Windows: Smart App Control

Many new Windows 11 PCs have Smart App Control on, and it can block the Python that uv downloads. Keep it on. The simplest way around it is the Docker setup in [step 1](#1-install). Or give the server your own Python:

1. Install Python 3.12 or later from [python.org](https://www.python.org/downloads/windows/), and select *Add python.exe to PATH*.
2. In a **new** PowerShell window, run:

    ```powershell
    python -m pip install "grpcio>=1.85.3" "protobuf>=7.35.1" "pypdf>=5"
    setx AIAPP_PYTHON (python -c "import sys; print(sys.executable)")
    ```

3. Close every VS Code window, open it again, and start the server.

## Install from a file or the command line

```bash
code --install-extension sandaal.aiapp-vscode
```

- **Marketplaces:** [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=sandaal.aiapp-vscode), and [Open VSX](https://open-vsx.org/extension/sandaal/aiapp-vscode) for VSCodium, Cursor and other editors that use it.
- **Offline:** download `aiapp-vscode-VERSION.vsix` from the [Download](../download.md) page, then in the Extensions view choose `…` → *Install from VSIX…*.

## Completion without the extension

With just the YAML extension, add this line at the top of `ai-app.yaml`:

```yaml
# yaml-language-server: $schema=https://raw.githubusercontent.com/Sandaal/ai-app-server/main/schema/ai-app.schema.json
```
