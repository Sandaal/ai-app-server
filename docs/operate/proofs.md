# Policy proofs

Tests show that the cases you thought of work. A proof shows that **no case** breaks a rule. `aiapp proofs` turns the server's authority limits, agent permissions and model routing into logic, and asks an SMT solver ([Z3](https://github.com/Z3Prover/z3)) whether they can conflict. When they can, it gives you the request that shows it.

```bash
aiapp proofs
```

```text
PROBLEM  finance/refund: the limit's arguments are the skill's arguments
         The limit names amout, which isn't an argument of refund. It is always missing, so every comparison with it is false.
PROBLEM  finance/hold: some valid call runs without a person
         No call the input schema allows is within the limit: every call waits for a person. (proved)
PROBLEM  finance/freeze: the limit can stop a call
         No call the input schema allows is outside the limit: it never asks a person, so its approvers never see a call. (proved)
PROBLEM  support/finance.wire: support may call finance.wire
         finance has no skill wire, so the grant allows nothing.
PROBLEM  chat: every sensitive request finds a deployment that may take it, for prompts up to 128000 tokens; sensitive requests only go to home
         A sensitive request with a 8001-token prompt and max_tokens unset finds no deployment that may take it, so it fails.
         example: {"max_tokens":"unset","prompt_tokens":8001,"sensitive":true}
6 hold, 5 problems, 0 unknown (Z3 4.15.8)
```

The command exits with an error when there is a problem, so a pipeline can stop on it. A "(proved)" result holds for every possible request, not only the ones tried.

## What it proves

| Check | The claim | What a problem means |
|---|---|---|
| **Limit runs** | Some call the skill's input schema allows is within its [authority limit](../build/mesh.md#authority-limits). | Every call waits for a person: the limit and the schema can't both hold (an enum the limit never matches, a bound outside the schema's range). |
| **Limit stops** | Some call the schema allows is above the limit. | The limit never asks a person, so its approvers never see a call. `limit: true` says so on purpose and is taken as written. |
| **Limit arguments** | Every name in the limit is one of the skill's arguments. | A typo such as `amout`: the argument is always missing, and the limit [fails closed](../build/mesh.md#authority-limits). |
| **Grants** | Each `can_call` entry names an agent and a skill that exist. | The grant allows nothing. |
| **Routing** | Every request finds a [deployment](residency.md) that may take it, for every prompt size up to the largest a deployment takes; with residency on, sensitive requests too. | A request of the size in the example fails. |

For limits, the solver reads the skill's input schema: types, `required`, `enum`, `const`, minimum and maximum, string lengths, `anyOf`, `oneOf` and `$ref`. A limit that compares strings, uses `in`, `and`, `or` and `not`, or reads nested arguments is modelled exactly as the server evaluates it.

**Every example is checked twice.** When the solver says a call runs without a person, the server also runs that call's arguments through the real limit. If the two disagree, the result is "unknown" and nothing is claimed.

## Re-run a proof yourself

Each proof is a short SMT-LIB script. `--smt` writes them, so anyone can re-run one with any SMT solver, without the server:

```bash
aiapp proofs --smt proofs/
z3 proofs/02-limit_runs-finance_hold.smt2      # unsat: no call is within the limit
```

`--all` lists the claims that hold too, and `--json` prints the report.

## In Admin and the API

In Admin, **Governance > Policy proofs** runs the check and lists each claim, its result and example; the SMT-LIB of each proof is under the table. Viewers can run it.

```bash
curl -H "Authorization: Bearer $ADMIN_KEY" https://ai.example.com/admin/proofs        # add ?smt=1 for the scripts
```

```javascript
const report = await admin.proofs({ smt: true });   // {checked, solver, ok, problems, unknown, findings}
```

One check runs at a time; a second gets `429`.

## What a proof doesn't cover

- **It proves the configuration, not the running system.** A deployment that is down, a quota that is used up, or a key that was revoked still fails calls. [Monitoring](monitoring.md) covers those.
- **Only what is listed above.** Field and row policies, guardrails and handler code aren't in the model yet.
- **Unknown facts stay unknown.** Something a limit uses that the solver can't model, such as a function, is left free: it can be either true or false. So a "holds" result is still true, and a problem may be only "unknown".

## Install

The server's image includes Z3. When you run the server another way, install it into the server's Python:

```bash
pip install "z3-solver>=4.15,<4.16"
```

Without it, grant and argument checks still run, and the others are "unknown".
