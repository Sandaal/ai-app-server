# Operate

For the people who run the server for others.

Most of it can be done in a browser, in [Admin](console.md), or with the `aiapp` command. Each guide shows both where both work.

| Task | Guide |
|---|---|
| See and manage the server and its apps in a browser | [Admin](console.md) |
| Before opening it to the network | [Security checklist](security.md) |
| Give apps keys, and keys roles | [API keys and roles](keys.md) |
| Sign people in with Entra ID or another OIDC provider | [Sign-in](sign-in.md) |
| Keep provider keys in Key Vault or HashiCorp Vault | [Secrets and vaults](secrets.md) |
| Who did what; send it to Splunk, Sentinel, Elastic… | [Audit log and SIEM](audit.md) |
| Prometheus, OpenTelemetry, Grafana, Azure Monitor | [Monitoring](monitoring.md) |
| Stop one app from hurting the others | [Quotas and limits](quotas.md) |
| See what AI costs by person, team, model and app, and set budgets | [Usage and cost](usage.md) |
| Check whether a change made the answers better | [Evaluations](../build/testing.md#evaluations-aiapp-eval) |
| Deploy safely and roll back | [Versions and rollback](versions.md) |
| Back up and restore | [Backups and restore](backups.md) |
| Something is wrong | [Troubleshooting](troubleshooting.md) |

**Deployment templates** (Helm chart, Azure Container Apps and AKS, the systemd unit) are in the public repository's [`deploy/`](https://github.com/Sandaal/ai-app-server/tree/main/deploy) folder. Report problems as [issues](https://github.com/Sandaal/ai-app-server/issues), and security issues [privately](https://github.com/Sandaal/ai-app-server/security).
