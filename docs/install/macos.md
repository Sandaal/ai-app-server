# Install on macOS

Works on macOS 12 or later, Intel and Apple silicon.

Choose one way to install: [with the installer script](#1-run-the-installer), or [by hand, without running a script](#install-without-a-script).

## 1. Run the installer

```bash
curl -fsSLO https://github.com/Sandaal/ai-app-server/releases/latest/download/install.sh
sh install.sh
```

The script picks the right download, checks its checksum, installs `aiapp` to `~/.local/bin` (or `/usr/local/bin` when run with `sudo`), and checks for Python. Make sure `~/.local/bin` is on your PATH, then: `aiapp version`.

## 2. Python

If the installer says so, install uv:

```bash
curl -LsSf https://astral.sh/uv/install.sh | sh
```

## 3. Start the server

```bash
aiapp serve
```

Data goes to `~/.aiapp`. Use a second terminal for other commands.

The first time, your browser opens the server's [home page](index.md#the-welcome-page). From there you can open [Admin](../operate/console.md), where you manage the server and your apps.

## Options

| Option | Command |
|---|---|
| A specific version | `sh install.sh --version v4.3.0` |
| Offline install | `sh install.sh --archive aiapp_4.0.1_darwin_arm64.tar.gz` with `SHA256SUMS` in the same folder |
| By hand | [Install without a script](#install-without-a-script) |

## Install without a script

You'll download one file, copy it to the folder where Macs keep command-line tools, and install uv. You need a Mac account that can install software, because one step asks for your password.

### Step 1. Download

1. Open the **Apple menu → About This Mac**. If it says *Chip: Apple M…*, you need the `arm64` file. If it says *Processor: Intel*, you need `amd64`.
2. Open the [latest release](https://github.com/Sandaal/ai-app-server/releases/latest) and scroll down to **Assets**.
3. Click the file whose name ends in `darwin_arm64.tar.gz` (Apple chip) or `darwin_amd64.tar.gz` (Intel). *Darwin* is the technical name for macOS.

### Step 2. Unpack it

Open your **Downloads** folder in Finder and double-click the file. You get a folder with a name like `aiapp_…_darwin_arm64`. Leave it in Downloads.

### Step 3. Copy it into place

This lets you type `aiapp` in any terminal. Open **Terminal** (press ⌘ Space, type `Terminal`, press Return) and run these two lines:

```bash
sudo mkdir -p /usr/local/bin
sudo install -m 0755 ~/Downloads/aiapp_*_darwin_*/aiapp /usr/local/bin/aiapp
```

Type your Mac password when asked. Nothing appears while you type; that's normal.

### Step 4. Install uv

Your apps run on Python. uv is a free tool that sets Python up for you. With [Homebrew](https://brew.sh):

```bash
brew install uv
```

### Step 5. Check that it works

**Close Terminal and open it again**, then run:

```bash
aiapp version
```

If you see a version number, you're done. Go to [Start the server](#3-start-the-server).

### If something goes wrong

| You see | Do this |
|---|---|
| `command not found: aiapp` | Open a new terminal. If it still happens, repeat step 3 and look for an error message. |
| `No such file or directory` in step 3 | The unpacked folder isn't in Downloads. Repeat step 2, or move the folder there. |
| An error in step 3 and you have downloaded `aiapp` before | Delete the older `aiapp_…` folders from Downloads, then repeat step 3. |
| `command not found: brew` | Install [Homebrew](https://brew.sh) first. Its [releases page](https://github.com/Homebrew/brew/releases/latest) has a normal `.pkg` installer. |
| macOS says it can't check or verify `aiapp` | The file isn't signed with Apple yet. [Check the download](#optional-check-the-download-is-genuine) first. If it's OK, open **System Settings → Privacy & Security**, scroll down, click **Open Anyway** next to `aiapp`, and run `aiapp version` again. On a company Mac, ask your IT team. |

### Optional: check the download is genuine

Do this after step 1 if you or your company want proof that the file wasn't changed. Download `SHA256SUMS` from the same release page into Downloads, then run:

```bash
cd ~/Downloads
shasum -a 256 -c --ignore-missing SHA256SUMS
```

You should see your file's name followed by `OK`. If it says `FAILED`, delete the file and download it again. If it says no file was verified, your browser has already unpacked the download: download it again with another browser, or turn off *Open "safe" files after downloading* in Safari's settings. To check who published it, see [Check the signature](../download.md#check-the-signature).

### Uninstall

Run `sudo rm /usr/local/bin/aiapp`. Your data stays in `~/.aiapp` until you delete that too.

!!! tip "Free local models on a Mac"
    Apple silicon runs small models well. Install [Ollama](https://ollama.com), run `ollama pull llama3.2 && ollama pull nomic-embed-text`, and create apps with `--provider ollama`.

Next: [connect a model](models.md).
