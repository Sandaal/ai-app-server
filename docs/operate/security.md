# Security checklist

For a security review, [Security and governance](../adopt/security.md) answers the usual questions, with the evidence and what isn't done yet.

The server starts safe: it listens on `127.0.0.1` only, and the CLI works only on the server machine. Before others can reach it, go through this list.

## Before opening it to the network

Admin's **Security and sign-in** page (select the server) shows who can use each app, and which ones are open to anyone.

- [ ] **Every app requires credentials:** [API keys](keys.md) or [sign-in](sign-in.md). Apps with neither are open to anyone who can reach them; the server warns about them at start.
- [ ] **HTTPS in front:** a reverse proxy (nginx, IIS, Caddy) or a Kubernetes ingress with TLS. Then listen on the network with `--addr 0.0.0.0:8080`, or keep `127.0.0.1` behind a local proxy.
- [ ] **The master key is backed up** separately from the data, and on Kubernetes kept in a Secret. See [Backups](backups.md).
- [ ] **The data folder is protected:** only the account running the server can read it. It holds the encrypted data, the master key and the admin socket that the CLI uses.
- [ ] **Provider keys are secrets,** not in app files: `aiapp secret set`, or a [vault](secrets.md).
- [ ] **Guardrails** fit each app: at least `pii-redaction` and `prompt-injection` for apps used by the public. See [Guardrails](../build/guardrails.md).
- [ ] **Quotas** on each app, so one can't use all the storage, memory or budget. See [Quotas](quotas.md).
- [ ] **CORS** lists only your own sites (`cors.origins`).
- [ ] **Try as** is `links` or `off` on a shared or production server (`--try-as`), so only an administrator's one-time link lets a browser use an app's demo people. See [Try as](keys.md#try-as).
- [ ] **Audit export** to your SIEM, if you have one. See [Audit log](audit.md).

## What the server does for you

| Area | Protection |
|---|---|
| Data at rest | documents, vectors, memory, jobs, events, secrets and the audit log encrypted (AES-256-GCM), with data keys wrapped by the master key. (The audit log is encrypted from v4.0.1.) |
| Logs and traces | never contain prompts or answers; only names, ids, sizes and timings |
| Apps | each runs in its own processes with memory and file-size limits, and can't reach another app's data through the server. App code runs as the server's own account, so it isn't a sandbox: deploy only code you trust |
| Deploys | a new version must start and pass a health check before it serves; a broken version is refused |
| Admin | the CLI and the local Admin use a socket in the data folder, not the network. Admin on the server machine can change settings, keys and secrets, so don't share its private link; the hosted Admin can't |
| Sign-in | tokens are verified (signature, issuer, audience, expiry); page sign-in uses PKCE and sealed cookies, with CSRF protection |
| Model calls | personal data can be redacted before it leaves (`pii-redaction`, `presidio`) |

## Reporting a vulnerability

Please report security issues privately through GitHub's *Report a vulnerability* on the [repository](https://github.com/Sandaal/ai-app-server/security), not in public issues.
