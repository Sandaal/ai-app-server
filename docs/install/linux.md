# Install on Linux

Works on x86_64 and arm64, on any distribution (glibc or musl).

Choose one way to install: [with the installer script](#1-run-the-installer), or [by hand, without running a script](#install-without-a-script).

## 1. Run the installer

```bash
curl -fsSLO https://github.com/Sandaal/ai-app-server/releases/latest/download/install.sh
sh install.sh
```

As root the binary goes to `/usr/local/bin`, otherwise to `~/.local/bin`. The script checks the download's checksum and checks for Python and uv. Install uv if it says so:

```bash
curl -LsSf https://astral.sh/uv/install.sh | sh
```

## 2a. Run it by hand

```bash
aiapp serve        # data in ~/.aiapp, listening on 127.0.0.1:8080
```

On a desktop: the first time, your browser opens the server's [home page](index.md#the-welcome-page). From there you can open [Admin](../operate/console.md), where you manage the server and your apps.

## 2b. Run it as a service (systemd)

```bash
sudo sh install.sh --service
```

This:

1. creates a system user `aiapp`,
2. keeps data in `/var/lib/aiapp`,
3. deploys every app folder in `/etc/aiapp/apps/` at start,
4. reads provider keys from `/etc/aiapp/env` (`KEY=value` lines; the file is created readable by root only),
5. listens on `127.0.0.1:8080`.

To manage it in a browser from your own computer, see [Admin](../operate/console.md#on-the-server-machine).

Manage it with:

```bash
systemctl status aiapp
journalctl -u aiapp -f
sudo -u aiapp AIAPP_DATA_DIR=/var/lib/aiapp aiapp apps     # CLI commands against the service
```

**Add a key** to `/etc/aiapp/env`, for example `OPENAI_API_KEY=sk-...`, then `sudo systemctl restart aiapp`.

## Install without a script

You'll download one file, copy it to the folder where Linux keeps extra commands, and install uv. You need an account that can use `sudo`.

### Step 1. Download

1. Open a terminal and run `uname -m`. If it prints `x86_64`, you need the `amd64` file. If it prints `aarch64`, you need `arm64`.
2. Open the [latest release](https://github.com/Sandaal/ai-app-server/releases/latest) and scroll down to **Assets**.
3. Click the file whose name ends in `linux_amd64.tar.gz` or `linux_arm64.tar.gz`, and save it in **Downloads**.

### Step 2. Unpack it

```bash
cd ~/Downloads
tar -xzf aiapp_*_linux_*.tar.gz
```

You get a folder with a name like `aiapp_…_linux_amd64`.

### Step 3. Copy it into place

This lets you type `aiapp` in any terminal. In the same terminal, run:

```bash
sudo mkdir -p /usr/local/bin
sudo install -m 0755 aiapp_*_linux_*/aiapp /usr/local/bin/aiapp
```

Type your password when asked. Nothing appears while you type; that's normal.

### Step 4. Install uv

Your apps run on Python. uv is a free tool that sets Python up for you. Choose your system:

=== "Ubuntu or Debian"

    ```bash
    sudo apt update
    sudo apt install pipx
    pipx install uv
    pipx ensurepath
    ```

=== "Fedora"

    ```bash
    sudo dnf install uv
    ```

=== "Arch"

    ```bash
    sudo pacman -S uv
    ```

=== "Other"

    Install [pipx](https://pipx.pypa.io) from your system's packages, then run `pipx install uv` and `pipx ensurepath`.

### Step 5. Check that it works

**Close the terminal and open a new one**, then run:

```bash
aiapp version
uv --version
```

If you see two version numbers, you're done. Go to [Run it by hand](#2a-run-it-by-hand).

### If something goes wrong

| You see | Do this |
|---|---|
| `aiapp: command not found` | Open a new terminal. If it still happens, repeat step 3 and look for an error message. |
| `uv: command not found` | Run `pipx ensurepath`, then sign out of Linux and back in. |
| An error in step 2 or 3 and you have downloaded `aiapp` before | Delete the older `aiapp_…` files and folders from Downloads, then repeat from step 2. |
| `Exec format error` | You have the file for the other processor type. Repeat from step 1. |
| `Unable to locate package pipx` | Your Ubuntu or Debian version is too old to include it. Use the [Docker image](docker.md) instead. |

### Optional: check the download is genuine

Do this after step 1 if you or your company want proof that the file wasn't changed. Download `SHA256SUMS` from the same release page into Downloads, then run:

```bash
cd ~/Downloads
sha256sum --check --ignore-missing SHA256SUMS
```

You should see your file's name followed by `OK`. If it says `FAILED`, delete the file and download it again. To check who published it, see [Check the signature](../download.md#check-the-signature).

### Uninstall

Run `sudo rm /usr/local/bin/aiapp`. Your data stays in `~/.aiapp` until you delete that too.

## Serve other machines

1. Read the [Security checklist](../operate/security.md).
2. Put a reverse proxy with HTTPS in front (recommended), or change `--addr` in `/etc/systemd/system/aiapp.service` to `0.0.0.0:8080` and run `sudo systemctl daemon-reload && sudo systemctl restart aiapp`.

Example nginx site (note `proxy_buffering off`, so chat answers stream):

```nginx
server {
  listen 443 ssl;
  server_name ai.example.com;
  ssl_certificate     /etc/ssl/certs/ai.example.com.pem;
  ssl_certificate_key /etc/ssl/private/ai.example.com.key;
  location / {
    proxy_pass http://127.0.0.1:8080;
    proxy_set_header Host $host;
    proxy_buffering off;
    proxy_read_timeout 300s;
    client_max_body_size 100m;
  }
}
```

Next: [connect a model](models.md).
