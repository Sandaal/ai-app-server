# Releases, upgrades and support

!!! note "Proposed"
    This policy is **proposed** (December 2026). It describes what the project intends to provide, and may change before it is final. Comments are welcome in [GitHub Discussions](https://github.com/Sandaal/ai-app-server/discussions).

## Versions

Releases follow [semantic versioning](https://semver.org): `MAJOR.MINOR.PATCH`.

| Release | Contains | Upgrade |
|---|---|---|
| Patch (4.1.**1**) | fixes only | in place, also as a rolling cluster upgrade |
| Minor (4.**2**.0) | new features; nothing that worked stops working | in place, also as a rolling cluster upgrade from the previous minor |
| Major (**5**.0.0) | may remove what was deprecated | read the release notes; through the last LTS of the previous major |

**What the compatibility promise covers:** the `ai-app.yaml` manifest, the Python and JavaScript SDKs, the HTTP API, the `aiapp` commands and their flags, `gateway.yaml` and the other server configuration files, and the data folder. Apps that deploy on a version deploy unchanged on every later minor and patch of the same major.

**The data folder:** a newer version reads data written by older ones and converts it when needed. Going back to an older minor after an upgrade isn't supported, so [back up](operate/backups.md) before upgrading. Going back to an older patch of the same minor is.

## Long-term support (LTS)

- **4.1 is the first LTS line.** An LTS line gets security fixes and fixes for data loss or outages for **18 months** after its first release.
- **Other minor releases** get fixes until the next minor release, and security fixes for **45 days** after it.
- **A new LTS line** is named no more often than every 9 months, at most one per major version. Upgrading from one LTS line to the next is supported directly, including as a rolling cluster upgrade.

| Line | Released | Fixes until | Status |
|---|---|---|---|
| 4.5 | December 2026 | the next minor release, then security fixes for 45 days | current |
| 4.3 | December 2026 | 45 days after 4.5.0 | security fixes only |
| 4.2 | December 2026 | 45 days after 4.3.0 | security fixes only |
| 4.1 (LTS) | December 2026 | June 2028 | proposed |
| 4.0 | November 2026 | 45 days after 4.1.0 | security fixes only |
| 3.x and older | | | not supported; upgrade to 4.1 |

## Deprecation

- **Announced first:** a feature, manifest key, SDK call, endpoint or command that will go away is marked **Deprecated** in the release notes ([CHANGELOG](https://github.com/Sandaal/ai-app-server/blob/main/CHANGELOG.md)) and in these docs, with what to use instead.
- **Kept working:** it keeps working for at least **9 months** after the announcement and through the rest of the major version and its LTS line.
- **Removed only in a major release.**
- **Security exceptions:** something that can't be kept safe may be changed sooner. The release notes and a security advisory say why.

## Upgrading a cluster without downtime

Every node runs every app, so a cluster can be upgraded one node at a time while it serves:

1. **Back up:** `aiapp backup` on the leader.
2. **Upgrade the followers, one at a time:** stop a follower, install the new version, start it, and wait until `aiapp cluster status` shows it `ok` again. During the upgrade the status lists each node's version and says that a rolling upgrade is in progress.
3. **Upgrade the leader last:** `aiapp cluster step-down` hands leadership to an upgraded node, then upgrade the old leader the same way. (Nodes before 4.1 have no step-down: stopping the leader starts an election, which takes about a second.)

During the upgrade, requests that change data wait out a change of leader instead of failing, for up to 9 seconds. Keep a load balancer in front of the nodes, so a request to a stopped node goes to another one.

**How this is tested:** every release runs `scripts/e2e-upgrade.sh`, which starts a three-node cluster on the previous release, deploys an app and writes to it, upgrades the followers and then the leader under constant traffic, and does a second rolling restart with `cluster step-down`. A release passes only if every write finds a node, no acknowledged write is lost, and data written before the upgrade reads back on every node.

## Security fixes

Report vulnerabilities privately with **Report a vulnerability** on the [Security tab](https://github.com/Sandaal/ai-app-server/security) (see [SECURITY.md](https://github.com/Sandaal/ai-app-server/blob/main/SECURITY.md)).

| Step | Target |
|---|---|
| Acknowledge a report | within 72 hours |
| Assess and agree on severity with the reporter | within 7 days |
| Release a fix: critical (CVSS 9.0 and above) | within 7 days of the assessment |
| Release a fix: high (7.0 to 8.9) | within 18 days |
| Release a fix: medium (4.0 to 6.9) | within 45 days |
| Release a fix: low | in the next planned release |

- **Where fixes go:** into the latest release and every supported LTS line.
- **Publication:** each fix is published as a [GitHub security advisory](https://github.com/Sandaal/ai-app-server/security/advisories) with a CVE when it qualifies, and credits the reporter unless they ask not to be named.
- **Verifying releases:** releases are signed and come with an SBOM ([verify a download](download.md#verify-a-download)).

### Disclosure record

Published advisories are listed on the [advisories page](https://github.com/Sandaal/ai-app-server/security/advisories). **None have been published to date** (December 2026).

## Getting help

| Channel | For | Response |
|---|---|---|
| [GitHub Discussions](https://github.com/Sandaal/ai-app-server/discussions) | questions, ideas, sharing how you use it | best effort |
| [YouTube channel](https://www.youtube.com/channel/UCP6IFZgucQqyAQYKiLsoYOQ) | walkthrough videos and release films | new films with releases |
| [GitHub issues](https://github.com/Sandaal/ai-app-server/issues) | bugs you can reproduce | best effort; data loss and outages first |
| Private vulnerability report | security issues | the targets above |

**Commercial support (proposed, not offered yet)** would add a private channel with response targets by severity:

- **Severity 1** (production down or data at risk): the same business day.
- **Severity 2** (a major feature broken, with no workaround): the next business day.
- **Severity 3** (questions and minor issues): within 7 business days.

It would also include help with upgrades. If your organization needs this, say so in [Discussions](https://github.com/Sandaal/ai-app-server/discussions).
