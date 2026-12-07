# Compliance evidence: control mappings

This page is for the people who assemble a system security plan (SSP) or an assessment package: for FedRAMP, StateRAMP, CMMC, or an agency's own authorization to operate. It maps NIST SP 800-53 Rev. 5 controls to what AI App Server provides, and says for each one who is responsible: the server, you, or both.

!!! warning "What this is, and isn't"
    AI App Server is software you run. It isn't a cloud service, so it has no FedRAMP authorization of its own. An authorization covers **your** system: your cloud, your network, your identity provider, your processes, and this server inside them. This page helps you write the server's part of the SSP. It is not an assessment, and the server hasn't had a third-party audit yet ([what isn't done yet](security.md#what-isnt-done-yet)).

**Responsibility:**
- **Server:** the server provides the control when it is configured as in the [deployment guide](../install/fedramp.md).
- **Shared:** the server provides part of it, and you configure or operate the rest.
- **You:** your environment or processes provide it. The server doesn't.

## Access control (AC)

| Control | Responsibility | How |
|---|---|---|
| AC-2 Account management | Shared | People are accounts in your identity provider (Entra ID or OIDC); the server keeps no passwords. API keys are created and revoked with `aiapp key`, and every change is audited. Keys don't expire by themselves: revoke them on your schedule. You manage the people's lifecycle in your IdP |
| AC-3 Access enforcement | Server | Roles required on each route (`roles:`), field and row [policies](../operate/policies.md), per-app data separation, per-tenant isolation (`tenant_isolation: true`), permissions on both sides of agent calls |
| AC-4 Information flow enforcement | Shared | Untrusted-input marks follow work through calls, jobs and events; [guardrails](../build/guardrails.md) redact before model calls; approved models only ([model governance](../install/models.md#model-governance)). Network egress limits are yours (firewall, proxy) |
| AC-5 Separation of duties | Shared | Console roles (viewer, auditor, operator, admin); approvals by named role. You assign the roles |
| AC-6 Least privilege | Shared | Runs as a non-root user; the hardened image drops all capabilities and uses a read-only root filesystem; administration only through a local socket. You give API keys and roles narrowly |
| AC-7 Unsuccessful logon attempts | Shared | Requests, including ones with wrong keys, are rate-limited per client. Interactive sign-in lockout is your IdP's |
| AC-11, AC-12 Session lock and termination | Shared | Page sessions are sealed cookies that expire; [step-up](../operate/sign-in.md) asks for a recent sign-in on sensitive routes (`max_age`). Idle lock on devices is yours |
| AC-17 Remote access | You | Administration isn't exposed on the network. Reach the server machine through your bastion or VPN |

## Audit and accountability (AU)

| Control | Responsibility | How |
|---|---|---|
| AU-2, AU-3 Event logging and content | Server | Model calls, tool and agent calls, guardrail decisions, approvals, freezes, sign-ins and actions in the console, every change through the admin socket (deploys, rollbacks, keys, secrets, quotas, backups, cluster changes; never the request body), data erasure and holds, refused access, and app events (`app.audit`), each with time, actor, app, action and outcome. See [Audit log](../operate/audit.md) |
| AU-4 Audit log storage capacity | Shared | The audit log grows with traffic in the data folder; [monitoring](../operate/monitoring.md) reports disk use. You size and watch the volume |
| AU-6 Audit review, analysis, reporting | Shared | Export as it happens to your SIEM (syslog over TLS, Splunk HEC, HTTPS, OpenTelemetry). Review is yours |
| AU-8 Time stamps | Shared | UTC timestamps from the host clock. You synchronize hosts (NTP) |
| AU-9 Protection of audit information | Server | Encrypted record by record (AES-256-GCM), hash-chained per node; `aiapp audit verify --all` finds changed, removed or inserted records. Keep `aiapp audit head` output or the SIEM copy outside the server |
| AU-11 Audit record retention | Shared | Kept until you remove it; the SIEM copy follows your retention policy |
| AU-12 Audit record generation | Server | Always on; apps can't turn it off |

## Configuration management (CM)

| Control | Responsibility | How |
|---|---|---|
| CM-2, CM-3 Baseline configuration, change control | Shared | Every app version is an immutable copy with a history; deploys need the administrator; `aiapp rollback`. Manifests live in your repository and your change process |
| CM-6 Configuration settings | Shared | The [deployment guide](../install/fedramp.md) lists the hardened settings. You record them in your baseline |
| CM-7 Least functionality | Server | The hardened image has no shell, package manager, Node.js or local model runtime. Features such as the Redis protocol, clusters and A2A are off until configured |
| CM-8 System component inventory | Shared | An SPDX SBOM with every release and on the image; `aiapp apps` and `aiapp gateway` list apps and models |
| CM-14 Signed components | Server | Releases and the image digest are signed with Sigstore (keyless); [verify a download](../download.md#verify-a-download) |

## Contingency planning (CP)

| Control | Responsibility | How |
|---|---|---|
| CP-9 System backup | Shared | Online, encrypted [backups](../operate/backups.md), verified on restore; the master key is kept apart. You schedule them and store copies off-site |
| CP-10 System recovery | Shared | Restore and version rollback are tested; [clusters](../operate/cluster.md) fail over in about a second with no acknowledged write lost. You run recovery exercises |

## Identification and authentication (IA)

| Control | Responsibility | How |
|---|---|---|
| IA-2 Identification and authentication | Shared | Sign-in through Entra ID or OIDC with signature, issuer, audience and expiry checks. MFA is enforced by your IdP; `step_up` can require it (`amr`, `acr`) on chosen routes |
| IA-5 Authenticator management | Server | API keys are random, stored hashed and shown once; cluster join tokens prove a secret without sending it |
| IA-8 Non-organizational users | Shared | Partner agents (A2A) authenticate with their own keys and reach only the skills offered to them |

## System and communications protection (SC)

| Control | Responsibility | How |
|---|---|---|
| SC-7 Boundary protection | You | Put the server behind your load balancer or ingress; restrict egress to your model endpoints and connectors |
| SC-8 Transmission confidentiality | Shared | Cluster traffic is TLS 1.3 with pinned certificates; RESP and SIEM export support TLS. Terminate HTTPS for callers at your proxy or ingress (the server listens on HTTP) |
| SC-12 Key establishment and management | Shared | A master key wraps per-app data keys. Keep the key file in a Kubernetes Secret or a mounted secret volume, separate from backups. The master key can't be held in an HSM yet |
| SC-13 Cryptographic protection | Server | The hardened image's core runs in FIPS 140-3 mode, using the Go Cryptographic Module (AES-256-GCM, SHA-256, HMAC, TLS 1.3). Check the module's CMVP certificate status for your package. The Python workers use the operating system's OpenSSL |
| SC-28 Protection of information at rest | Server | All app data, documents, vectors, secrets and the audit log are encrypted (AES-256-GCM). Add encrypted volumes with your cloud's keys for defense in depth |
| SC-39 Process isolation | Shared | Each app runs in its own worker processes with memory and file-size limits; app code isn't sandboxed from the server's account, so deploy only reviewed code |

## System and information integrity (SI)

| Control | Responsibility | How |
|---|---|---|
| SI-2 Flaw remediation | Shared | Security fixes on the published [timelines](../support.md#security-fixes), for the latest release and the LTS line. You apply them |
| SI-3 Malicious code protection | You | Scan uploaded files and app code with your tools. Uploads are stored encrypted and served with `nosniff` and a sandbox policy |
| SI-4 System monitoring | Shared | Prometheus metrics, OpenTelemetry traces, audit export. You monitor and alert |
| SI-7 Software and information integrity | Server | Signed releases; immutable app versions with hashes; tamper-evident audit chain; documents stored in authenticated segments |
| SI-10 Information input validation | Shared | Request size limits per route, JSON schemas for structured model output, guardrails on input and output. Your handlers validate their own inputs |
| SI-12 Information management and retention | Server | `data.retention`, erasure by person or tenant, and legal holds; see [Data retention and erasure](../operate/data-lifecycle.md) |

## Supply chain risk management (SR)

| Control | Responsibility | How |
|---|---|---|
| SR-3, SR-4 Supply chain controls and provenance | Shared | Releases built by CI from tagged commits, signed, with SBOMs. Build provenance (SLSA) isn't published |
| SR-11 Component authenticity | Server | Signatures in the public Rekor log; image pulled by digest |

## AI-specific controls

For an AI system, assessors increasingly ask for the controls that the NIST AI Risk Management Framework describes:

- **Approved models only:** model governance in `gateway.yaml` refuses models outside the approved list and floating versions.
- **Model cards:** each approved model's owner, purpose, limitations and data location, shown by `aiapp gateway`.
- **Evaluation before change:** the eval gate checks a model change with the app's own evaluations before it serves.
- **Human oversight:** approvals by named role, authority limits, and the kill switch.
- **Grounding:** extraction with the page and position of each value, and answers withheld without sources.

See [Model governance](../install/models.md#model-governance) and [Security and governance](security.md).

## Using this in your package

1. **Deploy** as in the [deployment guide](../install/fedramp.md), and record the settings in your configuration baseline.
2. **Copy the rows** that apply into your SSP's control implementation statements. Name the server as a component, and describe your part of each **Shared** row.
3. **Attach the evidence:**
   - the release's SBOM and signature check;
   - `aiapp version` (it says when FIPS mode is on);
   - `aiapp audit verify --all`;
   - a SIEM sample;
   - a backup and restore record.
4. **List the gaps** above, with your mitigations, in your plan of action and milestones (POA&M). The gaps: no HSM for the master key, HTTPS at a proxy, app code not sandboxed, and no third-party audit yet.
