# Supplier assurance

This page is for the procurement, risk and compliance teams that assess AI App Server as a supplier, for example under ISO/IEC 42001's supplier and third-party controls (A.10), an ISO/IEC 27001 supplier review or a vendor questionnaire. It says what we supply, what we never see, how releases are protected, how we fix vulnerabilities, and what isn't done yet.

!!! info "Short version"
    AI App Server is **software you run**. We don't host it, don't receive your data, and the server sends us nothing. Your model providers, not us, are the processors of the prompts your apps send them.

## What we supply, and what we don't

| | |
|---|---|
| **What it is** | A server you install on your own machines, Kubernetes or cloud account, plus SDKs, a VS Code extension and example apps |
| **Hosted service** | None. There is no AI App Server cloud and no account with us |
| **Your data** | Stays on your servers and with the services you configure. We never receive prompts, answers, documents, audit logs or credentials |
| **Telemetry** | None: no usage data, crash reports or update checks leave the server |
| **Sub-processors** | None of ours. The model providers, connectors and tools your apps use are **your** suppliers, chosen and contracted by you; the server shows which ones each app uses (`aiapp register`) |
| **Support access** | We have no access to your servers. Support works from what you choose to share (logs, versions, error messages) |
| **Licence** | The server is distributed as binaries and a container image and is free to use; the SDKs, example apps and templates are Apache 2.0 ([repository](https://github.com/Sandaal/ai-app-server)) |

## Who is responsible for what

For an AI management system (ISO/IEC 42001), responsibilities split like this. The [coverage map](iso-42001.md) goes control by control.

| Area | AI App Server provides | You keep |
|---|---|---|
| AI system inventory | The register: each app's owner, purpose, risk, models, data sources and versions (`aiapp register`) | Deciding what is in scope, and the owners |
| Impact assessment | A checked format, drafts per blueprint, approval and review dates enforced on deploy | Doing the assessment and approving it |
| Human oversight | Approvals by named role, authority limits, untrusted-input tracking, the kill switch, enforced by the server | Who the approvers are, and acting on what waits for them |
| Event logs | An always-on, encrypted, tamper-evident audit log, SIEM export, opt-in content capture | Reviewing the logs and keeping the SIEM copy |
| Verification | Tests with scripted models, evals, the eval gate on model changes, live quality monitoring | The criteria, and what pass rate is good enough |
| Model suppliers | Approved-model lists, pinned versions, model cards | Choosing and contracting the providers |
| Concerns and incidents | Concern reporting, records and resolution; evidence bundles | The incident process and notifying people affected |
| Infrastructure | Encrypted storage, signed releases, hardened image | Hosts, network, TLS termination, backups' storage, identity provider |

## Release integrity

- **Built by CI** from tagged commits; every release has `SHA256SUMS`.
- **Signed:** `SHA256SUMS` and the container image digest are signed keylessly with Sigstore, recorded in the public Rekor transparency log. [Check a download](../download.md#check-the-signature).
- **Software bill of materials:** an SPDX SBOM with every release, and in the image.
- **Hardened image:** no shell or package manager, runs as non-root with a read-only root filesystem; FIPS 140-3 mode for the core's cryptography.
- **Not yet:** build provenance (SLSA) isn't published.

## Vulnerabilities and support

- **Report:** see [SECURITY.md](https://github.com/Sandaal/ai-app-server/blob/main/SECURITY.md). We acknowledge reports within 72 hours and agree a severity within 7 days.
- **Fix times** after the assessment: critical (CVSS 9.0+) within 7 days, high within 18 days, medium within 45 days. The [support policy](../support.md#security-fixes) has the details and the disclosure record.
- **Long-term support:** 4.1 is the first LTS line (proposed): security fixes and fixes for data loss or outages for 18 months. See [Versions and support](../support.md).
- **Your evidence of our releases:** the signature check, the SBOM, and `aiapp version` (which shows FIPS mode).

## Data protection in the product

The [security and governance](security.md) page covers it in full: encryption at rest (AES-256-GCM, per-app keys), TLS for cluster traffic, sign-in with Entra ID or OIDC, roles, field and row policies, PII redaction before model calls, retention and erasure, and a run mode without internet access.

## What isn't done yet

We'd rather you hear it from us:

- **No third-party penetration test or audit**, and **no certification** of our own (SOC 2, ISO/IEC 27001, ISO/IEC 42001). AI App Server **helps you meet** ISO/IEC 42001; it isn't certified, and certification is of your organization, not of software.
- **Our ISO/IEC 42001 coverage map is our own** and hasn't been independently reviewed. Reviewing it against your AI management system is part of onboarding.
- **App code isn't sandboxed** from the server's account: deploy only code you trust.
- **The master key** can't yet be kept in an HSM, and key rotation isn't built.
- **The agent mesh is a preview.**

## Questionnaire answers

| Question | Answer |
|---|---|
| Where is our data processed and stored? | On your infrastructure, in the regions you choose; model calls go to the providers and regions you configure |
| Do you (the supplier) access, store or process our data? | No |
| Is data encrypted at rest and in transit? | At rest, always (AES-256-GCM). In transit: cluster traffic uses TLS 1.3; terminate HTTPS for callers at your proxy or ingress |
| Can we keep personal data from leaving our network? | Yes: PII redaction before model calls, local models, or fully offline operation |
| How are AI decisions logged? | Every model, tool and agent call, guardrail decision, approval and concern is an audit record; prompts and answers only with opt-in content capture |
| Can people override the AI? | Yes: approvals by role, authority limits, and a kill switch per agent or for all agents |
| How do you handle vulnerabilities? | Published fix times, signed releases, an SBOM; see above |
| Do you have certifications? | Not yet; see "What isn't done yet" |
| Can we audit the software? | You run it, so you can test it in your environment; the server's source isn't public |
