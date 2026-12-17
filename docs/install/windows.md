# Install on Windows

Works on Windows 10 and 11 and Windows Server 2019 or later, on x64 and ARM.

Choose one way to install: [with the installer script](#1-run-the-installer), or [by hand, without running a script](#install-without-a-script).

## 1. Run the installer

Open **PowerShell** (no admin rights needed) and run:

```powershell
irm https://github.com/Sandaal/ai-app-server/releases/latest/download/install.ps1 -OutFile install.ps1
powershell -ExecutionPolicy Bypass -File install.ps1
```

The script:

1. picks the right download for your CPU,
2. checks it against `SHA256SUMS`,
3. installs `aiapp.exe` to `%LOCALAPPDATA%\Programs\aiapp` and adds it to your PATH,
4. tells you whether Python or uv is ready.

**Open a new terminal** afterwards so the PATH change takes effect, then check: `aiapp version`.

## 2. Python

If the installer says Python isn't ready, install uv (recommended):

```powershell
powershell -ExecutionPolicy ByPass -c "irm https://astral.sh/uv/install.ps1 | iex"
```

!!! note "Use python.org or uv, not the Microsoft Store Python"
    The server limits each app's memory with a Windows *job object*. The Microsoft Store build of Python runs outside it, so memory limits can't be enforced; the server warns when it sees it.

## 3. Start the server

```powershell
aiapp serve
```

Your data goes to `%USERPROFILE%\.aiapp`. Leave the window open and use a second terminal for other commands.

The first time, your browser opens the server's [home page](index.md#the-welcome-page). From there you can open [Admin](../operate/console.md), where you manage the server and your apps.

## Options

| Option | Command |
|---|---|
| Start automatically when you sign in | `powershell -ExecutionPolicy Bypass -File install.ps1 -Service` |
| A specific version | `... install.ps1 -Version v4.3.0` |
| Offline install | download the zip and `SHA256SUMS` from [Download](../download.md), then `... install.ps1 -Archive .\aiapp_4.0.1_windows_amd64.zip` |
| By hand | [Install without a script](#install-without-a-script) |

## Install without a script

You'll download one file, put it in a folder, and tell Windows where that folder is. You don't need admin rights.

### Step 1. Download

1. Open the [latest release](https://github.com/Sandaal/ai-app-server/releases/latest) and scroll down to **Assets**.
2. Click the file whose name ends in `windows_amd64.zip`. If your PC has an ARM processor, choose `windows_arm64.zip`.

Not sure which? Open **Settings → System → About** and look at *System type*. Most PCs are x64, which is `amd64`.

### Step 2. Put it in a folder

1. Open your **Downloads** folder, right-click the zip, and choose **Extract All… → Extract**.
2. Open a File Explorer window, click the address bar, type `%USERPROFILE%` and press Enter. This is your own user folder.
3. Create a new folder there named `aiapp`.
4. In the extracted files, open the folder named `aiapp_…_windows_…` until you see `aiapp.exe`. Copy that one file into your new `aiapp` folder.

### Step 3. Tell Windows where it is

This lets you type `aiapp` in any terminal.

1. Open the **Start** menu, type `environment variables`, and open **Edit environment variables for your account**.
2. In the top list, click **Path**, then **Edit**.
3. Click **New** and type `%USERPROFILE%\aiapp`
4. Click **OK**, then **OK** again.

### Step 4. Install uv

Your apps run on Python. uv is a free tool that sets Python up for you. Open **Terminal** or **PowerShell** from the Start menu and run:

```powershell
winget install --id astral-sh.uv -e
```

### Step 5. Check that it works

**Close the terminal and open a new one**, then run:

```powershell
aiapp version
```

If you see a version number, you're done. Go to [Start the server](#3-start-the-server).

### If something goes wrong

| You see | Do this |
|---|---|
| `aiapp` is not recognized | Open a new terminal. If it still happens, check that `aiapp.exe` is directly inside the `aiapp` folder, then repeat step 3. |
| `winget` is not recognized | Install **App Installer** from the Microsoft Store, then repeat step 4. |
| Windows blocks `aiapp.exe` | The file doesn't have a Windows code-signing certificate yet. Don't turn protection off: use the [Docker image](docker.md), or ask your IT team to approve the file. |
| Windows blocks Python when an app starts | See [Windows: Smart App Control](../build/vscode.md#windows-smart-app-control). |

### Optional: check the download is genuine

Do this after step 1 if you or your company want proof that the file wasn't changed. Download `SHA256SUMS` from the same release page into the same folder, then run:

```powershell
cd ~\Downloads
Get-FileHash .\aiapp_*_windows_*.zip
Select-String windows .\SHA256SUMS
```

The long code under **Hash** must match the code next to your file's name. Capital letters don't matter. If it's different, delete the zip and download it again. To check who published it, see [Check the signature](../download.md#check-the-signature).

### Uninstall

Delete the `aiapp` folder and remove its line from **Path**. Your data stays in `%USERPROFILE%\.aiapp` until you delete that too.

## Serve other machines

By default only this computer can reach the server. To serve your network:

1. Read the [Security checklist](../operate/security.md) and require keys or sign-in for each app.
2. Start with `aiapp serve --addr 0.0.0.0:8080`, and allow port 8080 in Windows Defender Firewall.
3. Put HTTPS in front (IIS with Application Request Routing, or a reverse proxy).

Next: [connect a model](models.md).
