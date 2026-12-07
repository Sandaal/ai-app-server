# Download

**Latest release:** [github.com/Sandaal/ai-app-server/releases/latest](https://github.com/Sandaal/ai-app-server/releases/latest), with release notes.

The quickest way is the installer for your platform ([Windows](install/windows.md), [macOS](install/macos.md), [Linux](install/linux.md)), which picks the right file and checks it. To download by hand:

| Platform | File |
|---|---|
| Windows x64 | `aiapp_VERSION_windows_amd64.zip` |
| Windows ARM | `aiapp_VERSION_windows_arm64.zip` |
| macOS Apple silicon | `aiapp_VERSION_darwin_arm64.tar.gz` |
| macOS Intel | `aiapp_VERSION_darwin_amd64.tar.gz` |
| Linux x64 | `aiapp_VERSION_linux_amd64.tar.gz` |
| Linux arm64 | `aiapp_VERSION_linux_arm64.tar.gz` |
| VS Code extension | `aiapp-vscode-VERSION.vsix` |
| Installers | `install.ps1`, `install.sh` |
| Checksums | `SHA256SUMS` |
| Signatures (from v4.0.1) | `SHA256SUMS.sigstore.json`, `images.txt`, `images.txt.sigstore.json` |
| SBOM (from v4.1.0) | `aiapp_VERSION_sbom.spdx.json` (SPDX 2.3) |

**Docker:** `docker pull ghcr.io/sandaal/aiapp-server:latest` (amd64 and arm64). The hardened image (distroless, non-root, FIPS 140-3 mode) is `ghcr.io/sandaal/aiapp-server:4.1.0-hardened`.

**Helm chart and Azure templates:** in the [repository](https://github.com/Sandaal/ai-app-server), under `deploy/`.

## Verify a download

=== "Linux / macOS"

    ```bash
    sha256sum --check --ignore-missing SHA256SUMS      # macOS: shasum -a 256 -c --ignore-missing SHA256SUMS
    ```

=== "Windows"

    ```powershell
    (Get-FileHash .\aiapp_4.0.1_windows_amd64.zip -Algorithm SHA256).Hash
    # compare with the line for that file in SHA256SUMS
    ```

### Check the signature

Releases are signed with [Sigstore](https://www.sigstore.dev/), keylessly. The signer is this repository's `sign.yml` workflow, and each signature is recorded in the public Rekor log. With [cosign](https://docs.sigstore.dev/cosign/system_config/installation/) 2.6 or later:

```bash
cosign verify-blob --bundle SHA256SUMS.sigstore.json \
  --certificate-identity-regexp '^https://github.com/Sandaal/ai-app-server/\.github/workflows/sign\.yml@' \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com SHA256SUMS
sha256sum --check --ignore-missing SHA256SUMS
```

`Verified OK` means `SHA256SUMS` is the one the release workflow signed, so every file that checks against it is too.

**The Docker image:** `images.txt` holds the release image's digest. Verify it the same way (`--bundle images.txt.sigstore.json ... images.txt`), then pull by digest:

```bash
docker pull "$(sed 's/:[^:@]*@/@/' images.txt)"     # ghcr.io/sandaal/aiapp-server@sha256:...
```

**SBOM:**

- **For the binary:** `aiapp_VERSION_sbom.spdx.json` lists the modules compiled into it.
- **For the image:** it carries its own SBOM: `docker buildx imagetools inspect ghcr.io/sandaal/aiapp-server:VERSION --format '{{json .SBOM}}'`.

## Release notes

Each release's notes are on its [release page](https://github.com/Sandaal/ai-app-server/releases); the full history is in [CHANGELOG.md](https://github.com/Sandaal/ai-app-server/blob/main/CHANGELOG.md).
