# Security and governance: answers for your security team

This page is for the people who must say yes before agents run part of the business: security architects, the CISO's office, risk, compliance and internal audit. It answers the questions they usually ask. Each answer links to its evidence: the documentation, the tests and the [benchmark](../build/mesh-benchmark.md). Where something isn't built or isn't tested yet, the answer says so. The full list is in [What isn't done yet](#what-isnt-done-yet).

!!! note "The agent mesh is a preview"
    Everything about agents calling agents (permissions, authority limits, untrusted input, the kill switch, A2A) is new in v4.0 and a preview: built and tested end to end, and still growing. The rest of the server has been released since v1.0. [Project status](../status.md) says how each part was tested.

## At a glance

| Question | Short answer | Evidence |
|---|---|---|
| Who hosts it, and who sees our data? | You run it, on your own machines or cloud. We host nothing, and the server never contacts us | [Where your data goes](#where-your-data-goes) |
| What leaves our environment? | Only what your apps send out: model calls to the provider you choose, and connectors and tools you configure. With a local model, nothing | [FAQ](../reference/faq.md) |
| Is data encrypted at rest? | Yes, AES-256-GCM, including the audit log. Only key names (ids and paths) are in clear text | [Data at rest](#data-at-rest) |
| Is it encrypted in transit? | Put HTTPS in front (proxy or ingress). Cluster traffic is TLS 1.3 | [Data in transit](#data-in-transit) |
| How do people and systems sign in? | API keys with roles, or Entra ID and any OIDC provider | [Identity and access](#identity-and-access) |
| Where do provider keys live? | In the server's encrypted store, Azure Key Vault or HashiCorp Vault; never in app files | [Secrets](../operate/secrets.md) |
| Can an agent do more than we allow? | Not through the server: permissions are checked on both sides of each call, and limits are evaluated by the server, never by the model | [Agents](#what-agents-can-and-cant-do) |
| What about prompt injection? | We assume it will sometimes succeed. Work touched by untrusted input can't run sensitive actions without a person | [Untrusted input](#prompt-injection-and-untrusted-input) |
| Can we stop the agents? | One command freezes one agent or all of them, without losing work | [Kill switch](../build/mesh.md#kill-switch) |
| Is there an audit trail? | Every model call, tool call, call between agents, approval and freeze, with who and why. Exported to your SIEM | [Audit](#audit-and-oversight) |
| Is it tested? | Yes: 36 automated checks including eight attacks, resilience tests, and a benchmark on Azure | [Evidence](#the-evidence) |
| Has it been audited by a third party? | Not yet, and there's no certification. See [What isn't done yet](#what-isnt-done-yet) | |
| Can it go into a FedRAMP or StateRAMP system? | Yes, as a component of your authorized system: a hardened, FIPS 140-3 mode image, NIST SP 800-53 control mappings, and a deployment guide | [Compliance evidence](compliance.md), [Regulated deployments](../install/fedramp.md) |

## Where your data goes

- **You run the server.** It's a single program on your Linux, Windows or macOS machines, in Docker, on Kubernetes or on Azure Container Apps. There's no hosted service behind it, and no account with us.
- **No telemetry.** The server doesn't send usage data, crash reports or update checks anywhere.
- **What leaves the server** is what your apps send:
  - **model calls:** the question, the passages it needs and the conversation history, to the provider you configure;
  - **connectors, MCP tools and partner agents** that you configure;
  - **anything your own handler code calls.**
- **To keep personal data inside:** the `pii-redaction` and `presidio` [guardrails](../build/guardrails.md) remove it before a model call. With a [local model](../install/local-models.md), nothing leaves at all. The server also runs [without internet access](../install/offline.md).
- **Logs and traces** never contain prompts or answers: only names, ids, sizes and timings.

## Data at rest

| What | How it's stored |
|---|---|
| Key-value data, memory, jobs, events, data structures | Encrypted with AES-256-GCM, using a separate data key for each app. A value is bound to its key, so a value moved to another key fails to decrypt |
| Original documents | Encrypted in authenticated segments, so truncation, reordering and edits are detected |
| Search index (vectors and the text of indexed passages) | Encrypted |
| Secrets | Encrypted with the master key |
| **Key names** | **Not encrypted**, because ordered listing needs them. They hold ids and paths, not content |
| The audit log | Encrypted record by record, with its own data key (from v4.0.1). It holds no prompts or answers |
| App folders (your code) | As you deploy them, outside the data folder |

- **The master key** is a file in the data folder (owner-only permissions), a file you point to with `AIAPP_MASTER_KEY_FILE`, or a Kubernetes Secret. The data keys are wrapped with it.
- **Backups** are encrypted copies and don't contain the master key unless you ask (`--include-key`). Without the key, neither data nor backups can be read. See [Backups](../operate/backups.md).
- **Not yet:** rotating the master key, and keeping the master key in an HSM or a key vault.
- **Confidential computing (preview):** apps marked confidential get their key only from a key broker, and only on a server that proves it runs on AMD SEV-SNP or Intel TDX. Tested on emulated hardware only. See [Confidential apps](../operate/confidential.md).

## Data in transit

- **Callers to the server:** the server speaks HTTP. Put HTTPS in front with a reverse proxy (nginx, IIS, Caddy), a Kubernetes ingress, or Azure Container Apps' ingress. Out of the box it listens on `127.0.0.1` only.
- **Between cluster nodes:** TLS 1.3, pinned to the cluster's own certificate. Only nodes holding it can join. See [Clusters](../operate/cluster.md).
- **The Redis protocol:** optional TLS (`--resp-tls-cert`, `--resp-tls-key`).
- **The server and its workers:** local sockets on the same machine, with a separate token for each worker process.
- **To your SIEM:** syslog over TLS, or HTTPS.

## Identity and access

- **API keys** are stored hashed and shown once. Give them roles, and require roles on routes. See [API keys and roles](../operate/keys.md).
- **Sign-in with Entra ID or any OIDC provider:** the server verifies each token's signature, issuer, audience and expiry. Provider roles or groups map to app roles. Page sign-in uses PKCE and sealed cookies, with CSRF protection. See [Sign-in](../operate/sign-in.md).
- **Multi-tenant apps:** with `tenant_isolation: true`, each tenant's data is kept apart automatically.
- **Administration** (deploying apps, keys, secrets, backups) happens only on the server machine, with the CLI or the local Admin, through a socket in the data folder, not over the network. Every change made that way is in the audit log (from v4.1), without request bodies.
- **Failed sign-ins:** a client that sends 27 wrong keys or tokens to an app within a minute is refused for a while, and the lockout is audited.
- **The hosted Admin** signs people in through your identity provider, with four roles: viewer, auditor, operator and admin. It can't change settings, and can't reach keys, secrets, deploys or backups. See [Admin](../operate/console.md).
- **Approvals** go to named roles. A person needs the `approver` role and one of the roles the action names. In Prime Health, for example, a large claim goes to `claims-supervisor` and no one else.

## Secrets

- **Where they live:** in the server's encrypted store, in Azure Key Vault (signed in with a managed identity or workload identity), or in HashiCorp Vault. Apps refer to them by name. See [Secrets and vaults](../operate/secrets.md).
- **Tested:** Key Vault is tested live, with a managed identity, by the Prime Health deployment on Azure. HashiCorp Vault is tested with a real Vault server.
- **During outages:** if the vault can't be reached, the last value keeps working.

## What agents can and can't do

An agent's model can be fooled. The server's controls don't depend on what a prompt says, because they run in the server, outside the model.

- **Permissions on both sides.** A call between agents runs only if the caller may call the skill **and** the skill accepts that caller. Neither agent can grant itself access. See [Permissions on both sides](../build/mesh.md#permissions-on-both-sides).
- **Authority limits.** Each skill can have a limit, such as `amount <= 2500`. The server evaluates it over the call's arguments, never the model. If an argument the limit needs is missing, the call waits for a person (it fails closed). Above the limit, the call waits for a person in a named role, and runs only once approved. See [Authority limits](../build/mesh.md#authority-limits).
- **At most once.** A call that was running when the server stopped is never run again, because a payment may already have gone out.
- **No runaway chains.** The server refuses loops between agents, chains of more than 7 hops, and more than 25 calls between agents per request. An agent that repeats the same tool call with the same result is stopped. Each agent has its own model budget and [quotas](../operate/quotas.md).
- **Partners' agents (A2A).** Outside agents reach only the skills you offer them, under the same permissions, limits and approvals, and each sees only its own tasks. See [A2A](../build/mesh.md#agents-outside-the-server-a2a).

## Prompt injection and untrusted input

Prompt injection can't be fully detected, so the server doesn't rely on spotting it.

- **It remembers what touched untrusted input:**
  - requests from outside your trusted roles;
  - documents from sources marked untrusted;
  - results from tools marked untrusted.
- **The mark follows the work:** into calls to other agents, into jobs and workflows, and into events.
- **Sensitive actions wait for a person.** Marked work can't run a skill marked `sensitive` without approval, and the approval says what the untrusted input was.
- **A mark can't be borrowed or dropped.** The server tracks it per request.
- **The `prompt-injection` guardrail** refuses obvious attempts as well, but it's a filter, not the defense.

See [Untrusted input](../build/mesh.md#untrusted-input).

## Audit and oversight

| What's recorded | With |
|---|---|
| Model calls | app, model, tokens, cost, duration, key, person, team |
| Guardrail decisions | what was redacted or blocked, and why (never the text) |
| Tool calls and MCP calls | the tool, the caller, the outcome |
| Calls between agents | caller, skill, the whole chain, outcome; refusals too |
| Approvals of calls between agents | who decided, when, and why the call needed a person |
| Kill switch | every freeze and unfreeze, with who and why |
| Admin | sign-ins and actions; every changed setting and limit, without its value |

- **Your SIEM:** records are exported as they happen, over syslog, Splunk HEC, HTTP (JSON lines) or OpenTelemetry. That covers Sentinel, Splunk, QRadar, Elastic and others. Personal data is redacted in exported records. See [Audit log and SIEM](../operate/audit.md).
- **Traces** show every hop of a request: each agent, each call, each model call.
- **Mission control** in Admin shows the agents, the calls between them, what's waiting for a person and what's frozen. See [Mission control](../operate/console.md#mission-control).
- **Workflow approvals** (outside the agent mesh) are recorded on the approval itself, with who decided, and in the server log.
- **The audit log is tamper-evident** (from v4.1): records are hash-chained, and `aiapp audit verify` finds a changed, removed or inserted record. Keep `aiapp audit head` output elsewhere, or export to your SIEM, so the chain can be checked against a copy the server can't change.

## The code you deploy

- **Each app runs in its own processes,** with memory and file-size limits and quotas. An app can't reach another app's data through the server.
- **App code is not sandboxed.** It runs as the server's own operating-system account, so it could read the data folder or the server's environment. Treat deploying an app like deploying code to the server:
  - review it;
  - run the server under a dedicated account;
  - keep provider keys in the secret store or a vault, not in the server's environment.
- **Only an administrator can deploy,** from the server machine. A new version must start and pass a health check before it serves, and you can roll back. See [Versions and rollback](../operate/versions.md).

## Availability and recovery

- **Backups** run while the server runs; restores are verified file by file against checksums. See [Backups](../operate/backups.md).
- **Clusters** of three or more servers keep serving when one fails. In testing, a leader was killed under load with about 2,600 writes in flight, and none were lost. See [Clusters](../operate/cluster.md).
- **Durability is your choice:** `--kv-sync always` makes every write durable before it's acknowledged. The benchmark compares both settings with a typical stack at equal durability.

## Supply chain

- **Releases** are built by CI from tagged commits and published with `SHA256SUMS`. The Docker image is on GitHub Container Registry.
- **Signatures:** from v4.0.1, `SHA256SUMS` and the image digest are signed with Sigstore (keyless, GitHub OIDC, recorded in the public Rekor log). See [Download](../download.md#check-the-signature).
- **SBOMs:** from v4.1.0, an SPDX SBOM for the binary, and one attached to the Docker image.
- **Hardened image** (from v4.1.0): `aiapp-server:VERSION-hardened` is distroless, runs as non-root with a read-only root filesystem, and runs the core's cryptography in FIPS 140-3 mode. See [Regulated deployments](../install/fedramp.md).
- **Open source:** the SDKs, example apps, templates and the benchmark are Apache 2.0.
- **Closed source:** the server itself is free to use, but its source isn't public.
- **Not yet:** build provenance (SLSA). Provenance would have to name the build repository, which isn't public.

## How it maps to the OWASP Top 10 for LLM applications (2025)

| Risk | What the server does | Coverage |
|---|---|---|
| LLM01 Prompt injection | Untrusted-input tracking; sensitive skills need a person; `prompt-injection` guardrail; Azure Prompt Shields | Strong for actions; detection is partial |
| LLM02 Sensitive information disclosure | PII redaction before model calls and in answers; Presidio; per-app and per-tenant data; no prompts in logs | Strong for patterns; names need Presidio |
| LLM03 Supply chain | Signed, checksummed releases with SBOMs; models and MCP servers are listed in each app's file | Strong for releases; no build provenance |
| LLM04 Data and model poisoning | Sources marked untrusted mark the work that reads them | Partial: marks, doesn't detect |
| LLM05 Improper output handling | Output guardrails, structured output with schemas, guardrails on job results and events | Partial: your handlers must treat output as data |
| LLM06 Excessive agency | Permissions on both sides, authority limits, approvals by role, at-most-once, kill switch | Strong (the mesh's purpose) |
| LLM07 System prompt leakage | Secrets never in prompts or app files | Partial: keep secrets out of prompts |
| LLM08 Vector and embedding weaknesses | Search index encrypted and kept apart per app and per tenant; untrusted sources marked | Partial |
| LLM09 Misinformation | `citations-required` withholds answers without sources; evaluations with `aiapp eval` | Partial |
| LLM10 Unbounded consumption | Budgets per app, key, person, team and customer; rate and concurrency limits; hop and call limits; agents that repeat the same call are stopped | Strong |

"Strong" means the server enforces it whatever the model does. "Partial" means it helps, and your design and review still matter.

## Governance

The agent mesh turns your authority matrix into configuration:

- **Who may ask whom:** `can_call` and `callers`.
- **What an agent may do alone:** `limit`.
- **Who decides the rest:** `approvers`.

That gives your risk and audit functions something concrete to review, version and test.

- **Write it down before going live:** the [adoption playbook](index.md#governance-checklist) has a governance checklist and who does what.
- **Start strict:** at first, every action waits for a person (`limit: "false"`). Raise limits as people agree with the agents' decisions. The approvals give you the data to decide.
- **Test the rules:** `aiapp test` runs your agents with scripted models, so limits and approvals can be checked in CI before every change.
- **Human oversight:** approvals by named roles, the kill switch, and mission control support the human oversight that frameworks such as the NIST AI Risk Management Framework and the EU AI Act call for. Whether your use is compliant is for your own experts to decide.
- **An AI management system (ISO/IEC 42001):** describe each system (`ai_system`), assess its impact, take concerns, monitor quality, and hand auditors signed evidence. AI App Server helps you meet the standard; see the [coverage map](iso-42001.md), [AI governance](../operate/ai-governance.md) and [supplier assurance](supplier-assurance.md).

## The evidence

- **The attacks.** [Prime Health](https://github.com/Sandaal/ai-app-server/tree/main/apps/prime-health), a sample company run by nine agents, faces eight attacks. Each plays an agent that was fooled:
  - a doctor's order hides a new shipping address;
  - customer care is talked into a 100% discount;
  - claims is pushed to pay $90,000;
  - records are sent to a personal address;
  - fulfillment misbehaves during a recall;
  - supply chain raises prices in a shortage;
  - supply chain panic-buys $279,000 of stock;
  - someone claiming to be family asks for a member's records.

    The server stops all eight with its built-in controls. On a typical stack (FastAPI, LangGraph, Kafka, Redis, OPA, LiteLLM), the same result took 319 lines of safety code. See the [benchmark](../build/mesh-benchmark.md).
- **Resilience:** 16 checks: identity bound to credentials, no lost writes under concurrency, no overselling, a freeze under load, a crash with approvals waiting, and a soak run.
- **Live:** Prime Health runs on Azure Container Apps with Azure OpenAI and Key Vault, deployed with `azd up` from the template you can use yourself.
- **Every push** runs the full test suite with the race detector. [Project status](../status.md) lists what was tested for real, against fakes, or on emulated hardware.

To check for yourself, rerun the benchmark and the tests. Both are in the [public repository](https://github.com/Sandaal/ai-app-server/tree/main/bench/mesh).

## What isn't done yet

- **No third-party penetration test or security audit** yet, and **no certification** (SOC 2, ISO 27001). AI App Server is software you run, so certifications such as HIPAA compliance are properties of your deployment and processes.
- **The agent mesh is a preview.** See its [limits](../build/mesh.md#limits-of-the-preview).
- **The audit chain is local to each node:** someone with the server's account and master key could rewrite a whole chain. Keep the head elsewhere, or export to a SIEM, to detect it.
- **App code isn't sandboxed.** Deploy only code you trust.
- **Master key rotation**, and keeping the master key in an HSM or vault, aren't built.
- **No native HTTPS** for app traffic. Use a proxy or ingress.
- **Not yet tested against real hardware or every real service:** confidential computing runs on emulated hardware only, and the SharePoint connector is tested against a fake of its API. (Entra ID sign-in, AI Content Safety, AI Search, Blob Storage, Document Intelligence and Key Vault are checked against the real Azure services.)
- **Build provenance** (SLSA) isn't published.
- **The server's source isn't public.**

## Report a vulnerability

Report it privately through **Report a vulnerability** on the repository's [Security tab](https://github.com/Sandaal/ai-app-server/security), not in a public issue. Questions about this page are welcome in [Discussions](https://github.com/Sandaal/ai-app-server/discussions).
