# Regulated deployments (FedRAMP and StateRAMP ready)

This guide sets up AI App Server for a system that will go through FedRAMP, StateRAMP, or an agency's own authorization (ATO). It lists the settings an assessor expects, in the order you apply them. The [control mappings](../adopt/compliance.md) say which controls each setting supports.

!!! note
    The server is software you run inside **your** authorized environment, such as Azure Government, AWS GovCloud (US), or your own data center. It contacts nothing outside it except what you configure: your model endpoints, connectors, SIEM and identity provider.

## 1. Use the hardened image

```bash
docker pull ghcr.io/sandaal/aiapp-server:VERSION-hardened
```

Or build it yourself with `docker build -f Dockerfile.hardened`.

| | Standard image | Hardened image |
|---|---|---|
| Base | Debian with Python | distroless (Debian 12): no shell, no package manager |
| User | 10001 | 65532 (nonroot) |
| Root filesystem | writable | works read-only |
| Cryptography in the core | Go standard library | **FIPS 140-3 mode** (the Go Cryptographic Module, `GODEBUG=fips140=on`) |
| Handlers | Python and JavaScript | Python |
| Local models (llama.cpp), OCR (Tesseract) | included | not included: use Azure OpenAI in your region, and Document Intelligence |
| `requirements.txt` at deploy | installed with uv | not installed: build the packages into a derived image, under `/opt/site` (on `PYTHONPATH`) |

Check FIPS mode on the running server:

```bash
aiapp version          # aiapp v4.1.0 (abc1234, FIPS 140-3 mode)
```

!!! info "FIPS validation status"
    FIPS 140-3 mode uses the Go Cryptographic Module v1.0.0. Look up its current certificate in NIST's [CMVP database](https://csrc.nist.gov/projects/cryptographic-module-validation-program) for your authorization package. The Python worker processes don't encrypt data. They talk to the core over a local socket.

**Verify the image before you use it:** check the signature and pull by digest, as described in [Download](../download.md#verify-a-download). Scan the image in your registry as part of continuous monitoring.

## 2. Run it locked down

=== "Kubernetes"

    ```yaml
    # values.yaml for the Helm chart
    image:
      tag: VERSION-hardened
    podSecurityContext:
      runAsNonRoot: true
      runAsUser: 65532
      fsGroup: 65532
      seccompProfile: { type: RuntimeDefault }
    securityContext:
      allowPrivilegeEscalation: false
      readOnlyRootFilesystem: true
      capabilities: { drop: [ALL] }
    ```

    Add a `NetworkPolicy` that allows ingress only from your ingress controller, and egress only to your model endpoints, identity provider, SIEM and connectors.

=== "Docker"

    ```bash
    docker run -d --name aiapp --read-only --cap-drop ALL --security-opt no-new-privileges \
      --tmpfs /tmp -p 127.0.0.1:8080:8080 \
      -v aiapp-data:/data -v /srv/apps:/apps:ro \
      ghcr.io/sandaal/aiapp-server:VERSION-hardened
    ```

- **Data volume:** put `/data` on an encrypted volume, using your cloud's customer-managed keys. App data is already encrypted by the server, and the volume encryption adds defense in depth.
- **Apps folder:** mount `/apps` read-only, from your reviewed source.

## 3. Keys and secrets

- **The master key:** store it in a Kubernetes Secret or a secret volume, mounted with `AIAPP_MASTER_KEY_FILE`, never inside the data volume or its backups. Document who can read it.
- **Provider keys:** keep them in Azure Key Vault (with a managed identity) or HashiCorp Vault. See [Secrets](../operate/secrets.md).
- **Not available yet:** the master key can't be held in an HSM, and it can't be rotated. Record this in your POA&M.

## 4. Identity

- **Sign-in:** callers sign in with your IdP: Entra ID (including Azure Government's `login.microsoftonline.us`) or another OIDC provider that enforces MFA. See [Sign-in](../operate/sign-in.md).
- **Step-up:** require it on sensitive routes, with `step_up: { max_age: 15m, amr: [mfa] }`.
- **API keys:** only for systems, with the fewest roles. Revoke them on your schedule; they don't expire by themselves.
- **Failed attempts:** a client that sends 27 wrong keys or tokens to an app within a minute is refused for a while, and the lockout is audited.

## 5. Network and TLS

- **HTTPS:** terminate it at your ingress or load balancer with FIPS-validated TLS. The server listens on HTTP, so keep it on a private network.
- **Clusters:** nodes talk TLS 1.3 to each other. Open the cluster ports between nodes only.
- **Egress:** allow only your model endpoints (for example Azure OpenAI in Azure Government), your identity provider, your SIEM and your connectors.

## 6. Models

- **Approved models only:** list them in `gateway.yaml` and turn on the eval gate:

    ```yaml
    governance:
      approved: ["azure-openai/*"]
      pinned: true
      eval_gate: true
      cards:
        azure-openai/gpt-5.4-mini:
          owner: AI governance board
          data: Azure Government (US Gov Virginia); no retention
    ```

- **Personal data:** turn on the `pii-redaction` [guardrail](../build/guardrails.md) for apps that may send it to a model.

## 7. Audit and monitoring

- **Export the audit log** to your SIEM as it happens (syslog over TLS, Splunk HEC or HTTPS). See [Audit log](../operate/audit.md).
- **What's in it:** every change made through the admin socket, failed sign-in lockouts, refused access, model calls, approvals and data erasure.
- **Check the chain on a schedule:** run `aiapp audit verify --all` daily, and keep `aiapp audit head` output outside the server.
- **Monitor:** scrape the [metrics](../operate/monitoring.md), and alert on errors, budget and disk use.
- **Clocks:** keep host clocks synchronized (NTP).

## 8. Backups and recovery

- **Back up:** run `aiapp backup` on a schedule, to storage in your authorized boundary, and keep the master key apart from it.
- **Test recovery:** restore into a test server at least once a year, and after every major upgrade.
- **Clusters:** for availability, run three nodes across availability zones. Upgrade them with the [rolling upgrade](../support.md#upgrading-a-cluster-without-downtime).

## 9. Data retention

- **Retention limits:** set `data.retention` for each app, matching your records schedule.
- **Erasure and holds:** use `aiapp data erase` for erasure requests and `aiapp data hold` for litigation holds. See [Data retention and erasure](../operate/data-lifecycle.md).

## 10. Patching

- **Run the LTS line:** releases, fix timelines and the upgrade procedure are on [Releases, upgrades and support](../support.md).
- **Subscribe:** watch the repository's security advisories.

## Checklist for the assessor

- [ ] Hardened image, verified by signature, pulled by digest; `aiapp version` shows FIPS 140-3 mode
- [ ] Read-only root filesystem, non-root user, all capabilities dropped, no privilege escalation
- [ ] Data volume encrypted with customer-managed keys; master key in a secret store, not in backups
- [ ] HTTPS at the ingress; server on a private network; egress allow-list
- [ ] Sign-in through the IdP with MFA; step-up on sensitive routes; API keys reviewed
- [ ] `governance:` with approved, pinned models and the eval gate
- [ ] Audit export to the SIEM; `aiapp audit verify --all` scheduled
- [ ] Backups scheduled and a restore tested
- [ ] On a supported LTS release
- [ ] Gaps (no HSM for the master key, no key rotation, app code not sandboxed, no third-party audit yet) in the POA&M
