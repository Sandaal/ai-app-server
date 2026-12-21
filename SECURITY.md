# Security policy

Please report security vulnerabilities privately, using GitHub's **Report a vulnerability** button on the [Security tab](https://github.com/Sandaal/ai-app-server/security) of this repository. Don't open public issues for them.

Include the version (`aiapp version`), what you found, and how to reproduce it.

## What happens next (proposed targets)

| Step | Target |
|---|---|
| Acknowledge your report | within 72 hours |
| Assess it and agree on severity with you | within 7 days |
| Fix: critical (CVSS 9.0 and above) | within 7 days of the assessment |
| Fix: high (7.0 to 8.9) | within 18 days |
| Fix: medium (4.0 to 6.9) | within 45 days |
| Fix: low | in the next planned release |

Fixes go into the latest release and every supported LTS line. Each one is published as a [GitHub security advisory](https://github.com/Sandaal/ai-app-server/security/advisories), with a CVE when it qualifies. Reporters are credited unless they ask not to be.

## Supported versions

| Version | Security fixes |
|---|---|
| 4.5 | until 45 days after the next minor release |
| 4.3 | until 45 days after 4.5.0 |
| 4.2 | until 45 days after 4.3.0 |
| 4.1 (LTS) | until June 2028 |
| 4.0 | until 45 days after 4.1.0 |
| 3.x and older | no; upgrade to 4.1 |

The full policy: https://sandaal.github.io/ai-app-server/support/ (LTS, deprecation, upgrades and support).

Security guidance for running the server: https://sandaal.github.io/ai-app-server/operate/security/
