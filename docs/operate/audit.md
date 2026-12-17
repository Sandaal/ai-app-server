# Audit log and SIEM

The server keeps an encrypted audit log of what happens, without prompts or answers (apps that must keep them turn on [content capture](ai-governance.md#content-capture-keep-what-the-model-saw)). Each record is sealed with AES-256-GCM (from v4.0.1; the first start of v4.0.1 encrypts older records). From v4.1 the log is also tamper-evident: every record is hash-chained to the one before it ([below](#tamper-evidence)). If records must be kept where an administrator can't change them, also export them to your SIEM as they happen.

| Record type | Written when |
|---|---|
| `model_chat`, `model_embed`, … | a model is called: app, model, tokens, cost, duration, and who it was for: key, person, team and tenant |
| `agent_stopped` | an agent [repeated the same tool call](../build/agents.md#when-an-agent-repeats-itself) and was stopped |
| `guardrail` | a guardrail redacts or blocks (and why) |
| `tool_call`, `mcp_call` | a tool runs, or an MCP client calls the app |
| `config_changed` | someone changes an app's or the server's settings in Admin: which settings, never their values |
| `console_login`, `console_action` | someone signs in to the hosted Admin, or acts in it |
| `app_event` | an app records an event with `app.audit.record` (below) |
| `access_denied` | a signed-in caller is refused by a route's roles or step-up |
| `captures_read` | someone reads an app's [kept questions and answers](ai-governance.md#content-capture-keep-what-the-model-saw) |
| `data_erase`, `legal_hold`, `legal_hold_released` | [data erasure and legal holds](data-lifecycle.md) |

## Your app's own events

Record business events, such as an approval, an export or a change to a record, in the same log:

```python
await app.audit.record("claim.approve", "claim C-1077", details={"amount": "4500"})
await app.audit.record("export.patients", outcome="denied", details={"reason": "no consent"})
```

- **Filled in by the server:** the caller (`subject`), the tenant, the invocation and the time. The app can't set them, so it can't forge who did something.
- **`outcome`** is `success` (the default), `failure` or `denied`.
- **Limits:** up to 16 details, with values up to 1 KB.
- **Redaction:** with the `pii-redaction` guardrail, the target and details are redacted before they are written.
- **JavaScript:** `app.audit.record("claim.approve", { target, details })`.

## Read it

```bash
aiapp audit                                   # newest first
aiapp audit --app hr-bot --type model_ --since 24h
aiapp audit --subject oidc:1f2e... --json     # one person; JSON lines
aiapp logs hr-bot                             # just one app's model calls
```

In Admin, select **Audit log**. In the hosted Admin, it needs the `auditor` or `admin` role.

## Send it to your SIEM

!!! tip "In Admin"
    Select the server, then **Audit export and monitoring**. Start from an example for syslog, Splunk or OpenTelemetry; the server checks the text before saving it. See [Admin](console.md#manage-the-server).

Create `audit-export.yaml` in the data folder (or pass `--audit-export FILE`; Helm: `auditExport:`), then restart:

```yaml
sinks:
  - { name: siem, type: syslog, address: "siem.internal:6514", network: tls }       # RFC 5424 (tcp, tls or udp)
  - { name: splunk, type: http, url: "https://splunk:8088/services/collector", format: splunk,
      headers: { Authorization: "Splunk ${vault:secret/siem#hec}" } }
  - { name: elastic, type: http, url: "https://logs.example.com/ingest" }             # JSON lines
  - { name: otel, type: otlp, endpoint: "http://otel-collector:4318" }               # OpenTelemetry logs
exclude: [key]          # fields never exported
redact_pii: true        # default
```

| Type | Works with |
|---|---|
| `syslog` | QRadar, ArcSight, rsyslog, Sentinel via the AMA syslog connector |
| `http`, `format: splunk` | Splunk HTTP Event Collector |
| `http` (JSON lines) | Elastic, Logstash, Fluent Bit, Vector, any webhook |
| `otlp` | OpenTelemetry Collector, Grafana Loki, Datadog, Azure Monitor |

- **Personal data** in exported records is redacted; the local log keeps the full record.
- **When a SIEM is down**, records are retried; if its queue fills up, the copy is dropped (never the local record) and counted.
- **Check delivery:** `aiapp audit export`, or the metric `aiapp_audit_export_records_total`.

## Tamper evidence

From v4.1, each record carries:

- `seq`: its place in the chain;
- `prev`: the hash of the record before it;
- `hash`: the SHA-256 of its own content.

Changing, removing, reordering or inserting a record breaks the chain from that point on:

```bash
aiapp audit verify            # this server: intact, or BROKEN at record N and why
aiapp audit verify --all      # every member of a cluster; each node keeps its own chain
aiapp audit head              # the newest record's number and hash
```

**What it proves:**

- **With nothing kept elsewhere:** someone with the server's own account and its master key could rewrite the whole chain consistently.
- **With the head kept elsewhere:** keep `aiapp audit head` output where the server's account can't change it, such as a ticket, a change record or a scheduled job writing to another system. A later `verify` then proves that every record up to that head is unchanged, because the chain still ends in the same hash.
- **With SIEM export:** exported records include `seq` and `hash`, so the SIEM's copy can be compared with the server's.

Records written before v4.1 are reported as being from before the chain began. They aren't chained.
