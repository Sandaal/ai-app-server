# Agent mesh (preview)

An **agent mesh** is a set of department agents (Payments, Compliance, Customer Service and so on) that call each other through the server. Each agent is an ordinary app with a `mesh:` section. The server checks the permissions on every call between agents, so they don't depend on what a prompt says.

!!! note "Preview: new in v4.0.0"
    The agent mesh is new in v4.0.0 (Phase 4) and still a preview: built and tested, and still growing. Built and tested:

    - agents and the directory
    - calls between agents, with permissions on both sides
    - authority limits, which turn large actions into approvals
    - tracking of untrusted input, so sensitive actions wait for a person
    - a kill switch
    - events between agents, on topics the owning agent controls
    - loop and hop limits
    - tracing and audit
    - [mission control](../operate/console.md#mission-control) in Admin
    - A2A, both ways: outside agents call offered skills, and agents call outside agents

## Make an app an agent

```yaml
app: payments
version: "1"
routes:
  - { path: /ask, handler: "handlers:ask" }
mesh:
  department: Payments and Treasury
  purpose: Moves money and holds transfers for the bank.
  skills:
    - { name: hold_transfers, callers: [compliance, fraud] }      # an @app.tool in tools.py
    - { name: ask, route: /ask, description: Ask Payments about a transfer, callers: ["*"] }
  can_call: [compliance.screen]
```

- **Skills** are what the agent offers other agents. A skill is either an `@app.tool` function in `tools.py`, described by its docstring, or one of the app's routes. A route skill receives `{"message": ...}`; with `input: json`, it receives the caller's arguments as the request body.
- **`callers`** lists the agents allowed to call a skill, or `"*"` for every agent. It's required, so offering a skill to everyone is always a visible choice.
- **`can_call`** lists the skills this agent may call: `AGENT.SKILL`, or `AGENT.*` for all the skills an agent allows it.

## Permissions on both sides

A call is allowed only when **both** of these hold:
- the caller's `can_call` includes the skill;
- the skill's `callers` includes the caller.

Neither agent can give itself access to the other. `AGENT.*` only covers the skills that agent allows, so it never widens what the other side offers.

```bash
aiapp agents                  # every agent, its skills, and what it may call
aiapp agents show payments    # each skill with its callers, and each grant with why it isn't allowed
```

## Call another agent

=== "Python"

    ```python
    from aiapp import app, AgentCallRefused, AgentSkillError

    async def check(req):
        held = await app.agents.call("payments", "hold_transfers", customer_id="C-7", reason="sanctions match")
        answer = await app.agents.ask("payments", "When do transfers settle?")   # a route skill named "ask"
        return {"held": held, "answer": answer}
    ```

=== "JavaScript"

    ```js
    import { app, AgentCallRefused } from "@aiapp-server/server";

    export async function check(req) {
      const held = await app.agents.call("payments", "hold_transfers", { customer_id: "C-7", reason: "sanctions match" });
      const answer = await app.agents.ask("payments", "When do transfers settle?");
      return { held, answer };
    }
    ```

**Let the model choose whom to ask.** `app.agents.tools()` turns the skills this agent may call into tools for the model:

```python
result = await app.models.chat.run(
    "A customer reports a stolen card and a transfer they didn't make.",
    tools=await app.agents.tools(),          # payments__hold_transfers, fraud__score, ...
    system="You are the bank's customer service agent.",
)
```

The model only ever sees the skills the server would allow, and every call it makes is checked again.

**The callee knows who called.** The request's principal is `agent:CALLER` with the role `agent`, and the claim `mesh_chain` holds the agents so far (`compliance>payments`). The callee's own guardrails run on the arguments and on the result.

## Authority limits

An agent can be allowed to act alone only up to a limit, as a bank's approval-limits matrix allows each role. Above the limit, the call doesn't run. It waits for a person.

```yaml
skills:
  - name: transfer
    callers: [lending]
    limit: "amount <= 25000 and currency in ['USD', 'EUR']"
    approvers: [treasury-lead]      # roles that may approve calls above it (default: approver)
    approval_timeout: 24h           # default 24h
```

**The limit is an expression over the call's arguments**, evaluated by the server, never by the model:
- **Operators:** `==` `!=` `<` `<=` `>` `>=`, `in [...]`, `and`, `or`, `not`, and parentheses.
- **Values:** numbers (`25_000` is fine), quoted strings, `true`, `false` and `null`.
- **Names:** argument names, dotted for nested objects (`customer.country`).
- **Missing arguments fail closed:** an argument the limit needs that is missing makes the call wait.

**Above the limit:**
- The caller gets `ApprovalPending` (Python and JavaScript), with a `call_id`.
- An approval is created on the skill's agent, titled *"lending asks payments to run transfer, above its limit (...)"*, with the arguments and the chain. Only someone with the `approver` role **and** one of `approvers` can decide it: on the approvals page, with `aiapp approve`, or from the JS client.
- **Once approved,** the server runs the call itself, as `agent:CALLER`, with the claims `approved_by` and `approval`. The caller reads the outcome with `app.agents.result(call_id)`.
- **If rejected or expired,** it never runs.
- **If the permissions changed** while it waited, it is refused, not run.

```python
from aiapp import app, ApprovalPending

try:
    sent = await app.agents.call("payments", "transfer", to="ACME-1", amount=900_000)
except ApprovalPending as e:
    await app.kv.put(f"pending/{loan_id}", e.call_id)      # check later:
    # (await app.agents.result(e.call_id))["state"]  ->  waiting, done, rejected, expired, ...
```

```bash
aiapp agents calls --state waiting     # calls above a limit, and their approvals
aiapp approvals payments               # then: aiapp approve payments apr_... (or reject)
```

**At most once:** a call that was running when the server stopped is marked `interrupted` and never run again, because a payment may already have gone out. Check it by hand.

When a model uses `app.agents.tools()`, an approval-pending call reaches it as a tool error that says so. The model can then tell the user the request is waiting for a person.

## Untrusted input

Prompt injection can't be fully detected. A poisoned document or email can talk an agent into almost anything, and in a mesh that agent can then ask the others. So the server doesn't rely on spotting the attack. It **remembers which work was influenced by untrusted input**, and sensitive skills won't run that work without a person.

```yaml
mesh:
  trusted_roles: [staff]          # requests from these roles (and admins) are trusted
  skills:
    - { name: release_funds, callers: [treasury], sensitive: true, approvers: [treasury-lead] }
sources:
  - { path: ./inbox/, untrusted: true }      # outside documents
mcp:
  - { name: web, url: "https://...", untrusted: true }   # tools that return outside content
```

**What marks work as untrusted:**
- **A request** to the agent from anyone outside `trusted_roles`: customers, anonymous callers, other apps' keys, outside MCP clients. Admins are always trusted. Without `trusted_roles`, every outside request counts as untrusted.
- **A search hit** from a source marked `untrusted: true`, or any vector whose metadata has `untrusted: "true"`.
- **A tool result** from an MCP server marked `untrusted: true`.
- **Your code:** `await app.untrusted("an email from billing@example.com")` (JavaScript: `app.untrusted(...)`).

**Where the mark follows:**
- **Calls to other agents,** both ways: the callee's work is marked, and what it reads marks the caller's work too.
- **Jobs and workflows** the work starts.
- **Events** it publishes, through to their subscribers.

**When marked work calls a skill with `sensitive: true`:**
- It waits for one of the skill's `approvers`, exactly like a call above a limit.
- The approval says why: *"treasury asks payments to run release_funds: influenced by untrusted input (untrusted document letter.md)"*.
- Unmarked work runs the skill directly.

`await app.taint()` returns the reasons for the current request (`[]` when it's trusted). A called agent also sees them in the claim `aiapp_untrusted`.

A mark can't be borrowed or dropped. The server tracks it per invocation, and a call that doesn't come from a known invocation of the caller counts as untrusted. An approved call runs once, and what it does next is still marked.

## Events between agents

An agent can own **mesh topics**: events other departments subscribe to, such as a recall, a watchlist change or a price update. The owner decides who may subscribe and who else may publish:

```yaml
# quality/ai-app.yaml: the owner
mesh:
  topics:
    - name: recalls
      description: A recall started
      subscribers: [customer-care, claims]   # or ["*"]
      publishers: [supply-chain]             # besides quality itself; default none
      retention: 30d                         # default 7d
```

```yaml
# customer-care/ai-app.yaml: a subscriber
mesh:
  subscriptions:
    - { topic: quality.recalls, handler: "handlers:on_recall" }
```

```python
# quality: publish to its own topic (or AGENT.TOPIC for another agent's)
await app.agents.publish("recalls", {"lot": lot, "reason": reason}, key=lot)

# customer-care: the handler gets each record, in order, at least once
async def on_recall(req):
    recall = req.json()
    who = req.event.publisher        # "quality": set by the server, not the publisher
```

JavaScript: `app.agents.publish(topic, value, { key })` and `req.event.publisher`.

- **Delivery:** in order, at least once, with retries. After `max_attempts` (default 5) a record goes to the subscriber's own dead-letter topic, `quality.recalls.dead`. `from: latest` starts a new subscriber at the end instead of the beginning.
- **Both sides:** the subscriber declares the subscription, and the owner lists the subscriber. Until the owner allows it, records wait. `aiapp agents show` marks the subscription `✗` with the reason, and once the owner allows it, delivery starts without redeploying the subscriber.
- **Kept with the owner:** records are stored among the owner's topics as `mesh.recalls`, and count toward its storage. Plain `app.events.publish` can't write there: only `app.agents.publish`, which the server checks.
- **Untrusted input follows the record:** work influenced by untrusted input publishes marked records, and the subscriber's handler runs marked too.
- **Kill switch:** a frozen agent can't publish, and a frozen subscriber's records wait.
- **Audit:** every publish and refusal is recorded (`aiapp audit --type mesh_event`).

## Agents outside the server (A2A)

Agents on other platforms talk to yours over [A2A](https://a2a-protocol.org), the Agent2Agent protocol (version 1.0, JSON-RPC). Both directions go through the same checks as calls between your agents.

!!! tip "In Admin"
    Select the agent, then **AI agents (MCP and A2A)**. Choose which of its skills outside agents may call and which role they need. The page shows the agent card and the address to send a partner, and whether the key of each outside agent is stored.

**Offer skills to outside agents:**

```yaml
mesh:
  skills:
    - { name: availability, callers: [customer-care] }
  a2a:
    skills: [availability]     # only these; the rest stay inside
    roles: [partner]           # the caller's key or sign-in needs one; default: any authenticated caller
```

- **Agent card:** `GET /apps/AGENT/.well-known/agent-card.json` lists the offered skills, with their descriptions, and the endpoint.
- **Endpoint:** `POST /apps/AGENT/a2a`, with `Authorization: Bearer KEY`. Give partners keys with the role: `aiapp key create AGENT --name lakeshore --role partner`.
- **Methods:** `SendMessage`, `GetTask` and `CancelTask`. Streaming and push notifications aren't offered, and the card says so.

```bash
curl -X POST localhost:8080/apps/supply-chain/a2a -H "Authorization: Bearer $KEY" -H 'A2A-Version: 1.0' \
  -d '{"jsonrpc":"2.0","id":1,"method":"SendMessage","params":{"message":{"messageId":"m1","role":"ROLE_USER",
       "parts":[{"data":{"sku":"SALINE-1L"}}],"metadata":{"skill":"availability"}}}}'
```

- **The skill:** `message.metadata.skill` names it. It can be left out when the agent offers only one.
- **Arguments:** a data part holds the arguments. A text part becomes `{"message": TEXT}`, for route skills.
- **The result:** a task. A `TASK_STATE_COMPLETED` task carries the result as an artifact: a data part for JSON, a text part otherwise.
- **The same rules as calls inside:**
  - The caller's work is always untrusted, so `sensitive` skills wait for a person.
  - Calls above a limit wait for a person too: the task stays `TASK_STATE_WORKING`, its status says who decides, and `GetTask` shows the result once it ran.
  - A frozen agent answers `503`, while its card still answers.
  - Every call is audited, with the caller as `a2a:KEY-NAME`.

**Call outside agents:**

```yaml
mesh:
  remote:
    - { name: acme, url: "https://agents.acme.example/a2a", key: ACME_KEY, description: Acme's sales agent }
  can_call: [acme.quote]
```

```python
quote = await app.agents.call("acme", "quote", sku="GLOVE-M", qty=2)
```

- **The call:** the server sends `SendMessage`, with the arguments as a data part, the skill in the metadata, and the token from the secret `ACME_KEY` (`aiapp secret set ACME_KEY`).
- **The rules still apply:** `can_call` limits which of the outside agent's skills you may use, and the kill switch and the 25-call limit per request apply.
- **The reply is outside content:** your agent's work is untrusted from then on.
- **A task that's still running** comes back as `{"a2a_task": ID, "state": ...}`.

**Interoperability:** the official A2A Python SDK (`a2a-sdk` 1.3) reads the agent card, sends messages and gets tasks: `scripts/a2a_interop.py` checks it.

## Agent identity { #agent-identity }

A key says who may call. An agent identity proves which agent is calling, and who owns it. Each agent gets one when it is deployed:

- **A certificate:** the server's own agent CA issues one for each agent. It names the agent and its owner (`ai_system.owner`), and is valid for 24 hours.
- **Renewed:** a new certificate is issued when a third of its life is left, or when the owner changes.
- **Revoked when the agent is removed.**
- **Agents without an owner** are flagged in Admin and in `aiapp agents identity`.

**Calls between servers are signed.** When an agent calls an outside agent, the server adds the header `AIApp-Agent-Identity`. It holds a token the agent signs with its certificate's key, for that address only, valid for 5 minutes and accepted once. Other platforms ignore the header.

**Accept another server's agents:**

```bash
# on the other server
aiapp agents ca > hq-agents.pem
# on this one
aiapp agents trust add hq hq-agents.pem
```

```yaml
mesh:
  a2a:
    skills: [availability]
    require_identity: true          # refuse callers without a valid identity
    agents: [hq/payments]           # optional: only these, as SERVER/AGENT ("local" is this server)
```

A caller still needs a key, as before. With `require_identity`, its call is refused unless it also carries a valid identity:
- the certificate is issued by a CA this server trusts;
- the certificate hasn't expired;
- the certificate hasn't been revoked;
- the token was signed for this agent's address;
- the token is fresh and not used before.

A call with a bad identity is refused even without `require_identity`. Each refusal is in the audit log as `agent_identity_refused`, with the reason. An accepted identity is recorded on the call: the caller appears as `a2a:hq/payments`, with the certificate's owner and serial.

**When a key leaks:**

```bash
aiapp agents revoke payments --reason "key leaked"     # refused from now on; it gets a new one
aiapp agents revoke --serial 3f9a… --reason "..."      # another server's agent this server should refuse
aiapp agents identity                                  # certificates, owners, trusted servers, revoked ones
```

In Admin, **Mission control** has the same: each agent's certificate and owner, buttons to renew and revoke, the servers accepted, and the certificates revoked.

## Kill switch

Stop an agent at once, or the whole mesh, without losing anything:

```bash
aiapp agents freeze payments --reason "suspicious transfers"
aiapp agents freeze --all --reason "incident"      # every agent
aiapp agents unfreeze payments                     # or --all
```

Or in Admin's [mission control](../operate/console.md#mission-control), with the operator role.

**While an agent is frozen:**
- **Requests:** its routes and MCP server answer `503` with the reason. Its approvals page still works.
- **Calls between agents:** calls to it and from it are refused with `frozen`.
- **Work already running:** code in the agent's workers can't call models, tools, storage or other agents any more. A runaway loop stops at its next call.
- **Jobs and workflows:** they park where they are, without using up attempts. **Event deliveries** wait at their position, and **cron jobs** park as they come due.
- **Approved calls:** a call above a limit that is approved meanwhile waits too.

**When it's unfrozen,** parked jobs, held events and approved calls continue.

**Recorded and shared:** the freeze is stored, so it holds across restarts and on every node of a cluster. Every freeze and unfreeze is audited with who and why (`aiapp audit --type agent_frozen`). `aiapp agents` shows `FROZEN` against the agent.

## What the server refuses

`AgentCallRefused.code` (Python and JavaScript) says why a call was refused:

| Code | Meaning |
|---|---|
| `not_granted` | the caller's `can_call` doesn't include the skill |
| `not_allowed` | the skill's `callers` (or the topic's `publishers`) doesn't include the caller |
| `unknown_agent`, `unknown_skill`, `unknown_topic` | no such agent, skill or mesh topic |
| `not_an_agent` | the caller has no `mesh:` section |
| `loop` | the target is already in this chain: A asked B, and B asks A again |
| `too_many_hops` | the chain already has 7 hops |
| `too_many_calls` | the request already made 25 calls between agents |
| `approval_required` | above the skill's limit, or a sensitive skill called by untrusted work: `ApprovalPending`, which runs once approved |
| `frozen` | the caller or the target is frozen (kill switch) |

Over A2A, outside agents get JSON-RPC errors instead:
- `-32602`: the skill isn't offered, or the request doesn't say which;
- `-32001`: the task isn't found, or it's another caller's;
- `-32002`: a task can't be cancelled;
- `-32004`: the method isn't supported;
- `-32009`: another protocol version.

A skill that runs and fails raises `AgentSkillError`.

## Trace and audit

- **Traces:** a request's trace (`aiapp trace ID`) shows every hop: the call, the other agent's handler, and the calls that handler makes.
- **Audit:** every call and refusal is recorded with the caller, the skill, the chain and the outcome:

```bash
aiapp audit --type mesh_call
```

## Compared with a typical stack

The [agent mesh benchmark](mesh-benchmark.md) builds Prime Health twice, on AI App Server and on FastAPI, LangGraph, Kafka, Redis, OPA and LiteLLM, and measures both on the same machine: services, lines of code, attacks stopped, throughput, memory and model use.

## Limits of the preview

- **Calls are synchronous** and run within the server's handler timeout.
- **Limits per request:** the hop and call limits are fixed (7 and 25). Model cost per request isn't shared across hops yet; each agent's own budget applies.
- **Clusters:** in a cluster, both agents must run on the node that handles the request. This is the default, since apps run on every node.
- **A2A:** JSON-RPC only, with no streaming or push notifications. A task can't be cancelled: it runs to its end, or waits for the person who decides it.
- **Agent identities:**
  - Revocations are kept on each server: revoke another server's certificate with `--serial`.
  - A server behind a proxy that changes the path refuses the identity, since the token names the address.
  - Calls between agents on the same server don't carry one: the server itself vouches for them.
- **Mesh topics have one partition,** so all of a topic's records are delivered in one order.
- **Untrusted input from Kafka:** records that Kafka or Event Hubs bridges bring in aren't marked yet. Mark them in the subscriber with `app.untrusted(...)`.
- **Testing:** `aiapp test` tests one app at a time; tests that span several agents use a server with all of them deployed.
